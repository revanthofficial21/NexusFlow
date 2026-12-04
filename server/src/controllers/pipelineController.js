
const Pipeline = require("../models/Pipeline");
const { parsePaging } = require("../utils/paging");
const { validateGraph } = require("../compiler/validateGraph");
const {
  isDatabaseUnavailable,
  respondDatabaseUnavailable,
} = require("../utils/dbError");
const { getRegistry } = require("../streams/ruleRegistry");

/**
 * Mongoose validation and cast failures are the caller's fault (400). Everything
 * else is ours (500) and must not leak internal messages to the client.
 */
function handleError(res, error, fallbackMessage) {
  if (isDatabaseUnavailable(error)) {
    return respondDatabaseUnavailable(res);
  }

  if (error.name === "ValidationError" || error.name === "CastError") {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }

  console.error(`${fallbackMessage}:`, error.message);

  return res.status(500).json({
    success: false,
    message: fallbackMessage,
  });
}

// CREATE: Save a new pipeline
const createPipeline = async (req, res) => {
  try {
    const { name, description, nodes, edges, enabled } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Pipeline name is required",
      });
    }

    if (!Array.isArray(nodes) || !Array.isArray(edges)) {
      return res.status(400).json({
        success: false,
        message: "Nodes and edges must be arrays",
      });
    }

    // updatePipeline already refuses a non-boolean. Creating one accepted anything:
    // enabled: "false" is not false, so the rule was created running.
    if (enabled !== undefined && typeof enabled !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "enabled must be true or false",
      });
    }

    // Saving an unvalidated graph only defers the failure to /api/compiler/execute.
    const validation = validateGraph({ nodes, edges });

    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        message: "Invalid pipeline graph",
        errors: validation.errors,
      });
    }

    const pipeline = await Pipeline.create({
      enabled: enabled !== false,
      name: name.trim(),
      description: description || "",
      nodes,
      edges,
    });

    // Compiled before responding, so "saved" also means "running".
    const status = getRegistry().compile(pipeline.toObject());

    return res.status(201).json({
      success: true,
      message: "Pipeline saved successfully",
      pipeline,
      status,
    });
  } catch (error) {
    return handleError(res, error, "Unable to save pipeline");
  }
};

// READ: Get all saved pipelines
/**
 * Lists saved pipelines, newest first.
 *
 * Paged and searchable: the list is what a dropdown and a table both read, and it
 * used to return every rule ever saved.
 *
 *   page   1-based, default 1
 *   limit  default 50, max 200
 *   q      case-insensitive substring of the name
 */
const getPipelines = async (req, res) => {
  const { page, limit, skip } = parsePaging(req.query, {
    defaultLimit: 50,
    maxLimit: 200,
  });

  const { q } = req.query;

  // A repeated ?q= arrives as an array, and a RegExp built from it would throw.
  if (q !== undefined && typeof q !== "string") {
    return res.status(400).json({
      success: false,
      message: "q must be a single search term",
    });
  }

  try {
    const filter = {};

    if (q && q.trim() !== "") {
      // Escape the term: a name search for "(" is not a broken regex.
      const term = q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.name = { $regex: term, $options: "i" };
    }

    const [pipelines, totalRecords] = await Promise.all([
      Pipeline.find(filter)
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Pipeline.countDocuments(filter),
    ]);

    const registry = getRegistry();

    return res.status(200).json({
      success: true,
      count: pipelines.length,
      pagination: {
        page,
        limit,
        totalRecords,
        totalPages: Math.max(Math.ceil(totalRecords / limit), 1),
      },
      pipelines: pipelines.map((pipeline) => {
        const status = registry.status(pipeline._id);

        return {
          ...pipeline,
          running: status.running,
          enabled: pipeline.enabled !== false,
          suppressedAlerts: status.suppressedAlerts || 0,
        };
      }),
    });
  } catch (error) {
    return handleError(res, error, "Unable to retrieve pipelines");
  }
};

// READ: Get one pipeline by ID
const getPipelineById = async (req, res) => {
  try {
    const pipeline = await Pipeline.findById(req.params.id);

    if (!pipeline) {
      return res.status(404).json({
        success: false,
        message: "Pipeline not found",
      });
    }

    const status = getRegistry().status(pipeline._id);

    return res.status(200).json({
      success: true,
      pipeline: {
        ...pipeline.toObject(),
        running: status.running,
        suppressedAlerts: status.suppressedAlerts || 0,
      },
    });
  } catch (error) {
    // Only a malformed ObjectId is the caller's fault; a dropped connection is not.
    if (error.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid pipeline ID",
      });
    }

    return handleError(res, error, "Unable to retrieve pipeline");
  }
};

// UPDATE: Update an existing pipeline
const updatePipeline = async (req, res) => {
  try {
    const { name, description, nodes, edges, enabled } = req.body;

    const updates = {};

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({
          success: false,
          message: "Pipeline name cannot be empty",
        });
      }
      updates.name = name.trim();
    }

    if (description !== undefined) {
      updates.description = description;
    }

    if (nodes !== undefined) {
      if (!Array.isArray(nodes)) {
        return res.status(400).json({
          success: false,
          message: "Nodes must be an array",
        });
      }
      updates.nodes = nodes;
    }

    if (edges !== undefined) {
      if (!Array.isArray(edges)) {
        return res.status(400).json({
          success: false,
          message: "Edges must be an array",
        });
      }
      updates.edges = edges;
    }

    if (enabled !== undefined) {
      if (typeof enabled !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "enabled must be true or false",
        });
      }
      updates.enabled = enabled;
    }

    // An empty body used to return 200 and change nothing, which reads as success.
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No updatable fields provided",
      });
    }

    // A partial update (only nodes, or only edges) has to be validated against
    // what is already stored, not against an empty array - otherwise every
    // single-field update was rejected with "node has no input".
    if (updates.nodes !== undefined || updates.edges !== undefined) {
      const existing = await Pipeline.findById(req.params.id).lean();

      if (!existing) {
        return res.status(404).json({
          success: false,
          message: "Pipeline not found",
        });
      }

      const validation = validateGraph({
        nodes: updates.nodes ?? existing.nodes,
        edges: updates.edges ?? existing.edges,
      });

      if (!validation.valid) {
        return res.status(400).json({
          success: false,
          message: "Invalid pipeline graph",
          errors: validation.errors,
        });
      }
    }

    const pipeline = await Pipeline.findByIdAndUpdate(
      req.params.id,
      updates,
      {
        // mongoose 9 deprecates `new`; returnDocument is the supported spelling.
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (!pipeline) {
      return res.status(404).json({
        success: false,
        message: "Pipeline not found",
      });
    }

    const status = getRegistry().compile(pipeline.toObject());

    return res.status(200).json({
      success: true,
      message: "Pipeline updated successfully",
      pipeline,
      status,
    });
  } catch (error) {
    return handleError(res, error, "Unable to update pipeline");
  }
};

// DELETE: Delete a pipeline
const deletePipeline = async (req, res) => {
  try {
    const pipeline = await Pipeline.findByIdAndDelete(
      req.params.id
    );

    if (!pipeline) {
      return res.status(404).json({
        success: false,
        message: "Pipeline not found",
      });
    }

    getRegistry().stop(req.params.id);

    return res.status(200).json({
      success: true,
      message: "Pipeline deleted successfully",
    });
  } catch (error) {
    if (error.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid pipeline ID",
      });
    }

    return handleError(res, error, "Unable to delete pipeline");
  }
};

module.exports = {
  createPipeline,
  getPipelines,
  getPipelineById,
  updatePipeline,
  deletePipeline,
};
