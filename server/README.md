# NexusFlow Backend

## Telemetry history pagination

`GET /api/telemetry/history` continues to use offset pagination by default.
For large histories, use cursor pagination to avoid increasingly expensive
`skip` operations:

```http
GET /api/telemetry/history?pagination=cursor&deviceId=sensor-001&limit=100
```

The optional `deviceId` filter can be omitted. `limit` defaults to 10 and must
be between 1 and 100. A successful response contains:

```json
{
  "success": true,
  "pagination": {
    "mode": "cursor",
    "limit": 100,
    "hasMore": true,
    "nextCursor": "<opaque cursor token>"
  },
  "data": []
}
```

Pass `pagination=cursor` and the returned token to retrieve the next page:

```http
GET /api/telemetry/history?pagination=cursor&deviceId=sensor-001&limit=100&cursor=<opaque-cursor-token>
```

Cursor tokens are bound to the `deviceId` filter. Use the same filter for every
page; malformed tokens or a filter mismatch return `400`. When `hasMore` is
false, `nextCursor` is `null`. Offset pagination retains its existing `page`,
`limit`, and total-count response.

The cursor query uses descending `(timestamp, _id)` ordering so readings with
the same timestamp are not skipped between pages. MongoDB startup ensures a
compound index on `metadata.deviceId` and descending `timestamp` for
device-filtered history queries.
