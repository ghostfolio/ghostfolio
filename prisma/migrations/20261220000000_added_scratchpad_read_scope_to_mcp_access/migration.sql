-- Grant the scope to read the scratchpad to the existing accesses of the model context protocol which can read the monetary values
UPDATE "Access"
SET "scopes" = array_append("scopes", 'scratchpad:read')
WHERE "type" = 'MCP'
  AND 'portfolio:read:values' = ANY("scopes")
  AND NOT ('scratchpad:read' = ANY("scopes"));
