// Checks a value against the JSON Schema the service publishes for a session, as the service does: answers `[{field, reason}]`, empty when the value is valid.

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const DATE_TIME = /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/;

const TYPES = {
  string: (value) => typeof value === 'string',
  integer: (value) => Number.isInteger(value),
  number: (value) => typeof value === 'number' && Number.isFinite(value),
  boolean: (value) => typeof value === 'boolean',
  null: (value) => value === null,
  object: isObject,
  array: Array.isArray,
};

const lengthOf = (text) => [...text].length;
const fault = (field, reason) => [{ field, reason }];

function reference(schema, root) {
  const path = schema.$ref.replace(/^#\/?/, '').split('/').filter(Boolean);
  return path.reduce((node, part) => node?.[part], root);
}

function numberFaults(value, schema, path) {
  const faults = [];
  if (schema.minimum !== undefined && value < schema.minimum) faults.push(...fault(path, `must be at least ${schema.minimum}`));
  if (schema.maximum !== undefined && value > schema.maximum) faults.push(...fault(path, `must be at most ${schema.maximum}`));
  if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) faults.push(...fault(path, `must be above ${schema.exclusiveMinimum}`));
  return faults;
}

function stringFaults(value, schema, path) {
  const faults = [];
  if (schema.minLength !== undefined && lengthOf(value) < schema.minLength) faults.push(...fault(path, `must hold at least ${schema.minLength} characters`));
  if (schema.maxLength !== undefined && lengthOf(value) > schema.maxLength) faults.push(...fault(path, `must hold at most ${schema.maxLength} characters`));
  if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) faults.push(...fault(path, `must match ${schema.pattern}`));
  if (schema.format === 'date-time' && !(DATE_TIME.test(value) && Number.isFinite(Date.parse(value)))) faults.push(...fault(path, 'must be an ISO date-time'));
  return faults;
}

function objectFaults(value, schema, root, path) {
  const faults = [];
  const names = Object.keys(value);
  if (schema.maxProperties !== undefined && names.length > schema.maxProperties) faults.push(...fault(path, `must hold at most ${schema.maxProperties} keys`));
  for (const name of schema.required ?? []) if (!(name in value)) faults.push(...fault(`${path}.${name}`, 'is required'));
  for (const name of names) {
    const own = `${path}.${name}`;
    if (schema.propertyNames) faults.push(...checked(name, schema.propertyNames, root, own));
    if (schema.properties && name in schema.properties) faults.push(...checked(value[name], schema.properties[name], root, own));
    else if (isObject(schema.additionalProperties)) faults.push(...checked(value[name], schema.additionalProperties, root, own));
    else if (schema.additionalProperties === false) faults.push(...fault(own, 'is not a key of the format'));
  }
  return faults;
}

function arrayFaults(value, schema, root, path) {
  const faults = schema.maxItems !== undefined && value.length > schema.maxItems ? fault(path, `must hold at most ${schema.maxItems} items`) : [];
  if (schema.items) value.forEach((item, index) => faults.push(...checked(item, schema.items, root, `${path}[${index}]`)));
  return faults;
}

function checked(value, schema, root, path) {
  if (schema.$ref) return checked(value, reference(schema, root), root, path);
  if (Array.isArray(schema.anyOf)) {
    const attempts = schema.anyOf.map((branch) => checked(value, branch, root, path));
    return attempts.some((attempt) => attempt.length === 0) ? [] : attempts.sort((a, b) => a.length - b.length)[0];
  }
  if ('const' in schema && value !== schema.const) return fault(path, `must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) return fault(path, `must be one of ${schema.enum.join(', ')}`);
  if (schema.type && !TYPES[schema.type](value)) return fault(path, `must be of type ${schema.type}`);
  if (typeof value === 'number') return numberFaults(value, schema, path);
  if (typeof value === 'string') return stringFaults(value, schema, path);
  if (Array.isArray(value)) return arrayFaults(value, schema, root, path);
  return isObject(value) ? objectFaults(value, schema, root, path) : [];
}

export const schemaFaults = (value, schema) => checked(value, schema, schema, '').map(({ field, reason }) => ({ field: field.replace(/^./, ''), reason }));
