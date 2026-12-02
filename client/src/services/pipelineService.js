
import axios from "axios";

const API_BASE =
  import.meta.env.VITE_API_URL || "http://localhost:5000";

const API_URL = `${API_BASE}/api/pipelines`;

// Save a new pipeline
export const savePipeline = async (pipeline) => {
  const response = await axios.post(API_URL, pipeline);
  return response.data;
};

// List pipelines. Paged and searchable; the server clamps limit to 200.
export const getPipelines = async ({ page, limit, q } = {}) => {
  const params = {};

  if (page) params.page = page;
  if (limit) params.limit = limit;
  if (q) params.q = q;

  const response = await axios.get(API_URL, {
    params: Object.keys(params).length > 0 ? params : undefined,
  });

  return response.data;
};

// Get one pipeline
export const getPipelineById = async (id) => {
  const response = await axios.get(`${API_URL}/${id}`);
  return response.data;
};

// Update pipeline
export const updatePipeline = async (id, pipeline) => {
  const response = await axios.put(
    `${API_URL}/${id}`,
    pipeline
  );
  return response.data;
};

// Delete pipeline
export const deletePipeline = async (id) => {
  const response = await axios.delete(`${API_URL}/${id}`);
  return response.data;
};
