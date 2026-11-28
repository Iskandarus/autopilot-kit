// Fits a value to a JSON Schema of the service: keys become the schema's snake-case names, keys it does not name are dropped, and the values of loose objects pass as they are.

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

export const snakeName = (key) => key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Za-z])(\d)/g, '$1_$2').toLowerCase();

function resolved(schema, root) {
  let current = schema;
  for (const seen = new Set(); isObject(current) && typeof current.$ref === 'string' && !seen.has(current.$ref);) {
    seen.add(current.$ref);
    const path = current.$ref.replace(/^#\/?/, '').split('/').filter(Boolean).map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
    current = path.reduce((node, part) => (isObject(node) ? node[part] : undefined), root);
  }
  return current;
}

const objectKind = (schema) => isObject(schema) && (schema.type === 'object' || 'properties' in schema || 'additionalProperties' in schema);
const arrayKind = (schema) => isObject(schema) && (schema.type === 'array' || 'items' in schema);

function branchFor(value, schema, root) {
  const node = resolved(schema, root);
  const branches = isObject(node) ? (node.anyOf ?? node.oneOf ?? node.allOf) : undefined;
  if (!Array.isArray(branches)) return node;
  const fits = Array.isArray(value) ? arrayKind : objectKind;
  return branches.map((branch) => branchFor(value, branch, root)).find(fits);
}

function shapedObject(value, schema, root) {
  if (isObject(schema.properties)) {
    const entries = Object.entries(value).map(([key, inner]) => [snakeName(key), inner]);
    return Object.fromEntries(entries.filter(([name, inner]) => Object.hasOwn(schema.properties, name) && inner !== undefined).map(([name, inner]) => [name, shapedValue(inner, schema.properties[name], root)]));
  }
  if (schema.additionalProperties === false) return {};
  if (!isObject(schema.additionalProperties)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, inner]) => inner !== undefined).map(([key, inner]) => [key, shapedValue(inner, schema.additionalProperties, root)]));
}

export function shapedValue(value, schema, root = schema) {
  if (value === null || typeof value !== 'object') return value;
  const node = branchFor(value, schema, root);
  if (Array.isArray(value)) return arrayKind(node) && isObject(node.items) ? value.map((item) => shapedValue(item, node.items, root)) : value;
  return objectKind(node) ? shapedObject(value, node, root) : value;
}
