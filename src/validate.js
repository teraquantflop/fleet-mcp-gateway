function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function matchesType(value, expected) {
  const types = Array.isArray(expected) ? expected : [expected];
  const actual = typeOf(value);
  return types.some((t) => {
    if (t === "integer") return actual === "number" && Number.isInteger(value);
    if (t === "number") return actual === "number" && Number.isFinite(value);
    return actual === t;
  });
}

export function validateAgainstSchema(value, schema, path = "$") {
  const errors = [];
  if (!schema || typeof schema !== "object") return errors;

  if (schema.type && !matchesType(value, schema.type)) {
    errors.push(`${path} must be ${[].concat(schema.type).join(" or ")}`);
    return errors;
  }

  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${path} must be one of ${schema.enum.join(", ")}`);
  }
  if (Array.isArray(schema.oneOf) && schema.oneOf.length) {
    const matched = schema.oneOf.some(
      (option) => validateAgainstSchema(value, option, path).length === 0,
    );
    if (!matched) {
      errors.push(`${path} does not match an allowed shape`);
    }
  }
  if (schema.const !== undefined && value !== schema.const) {
    errors.push(`${path} must equal ${JSON.stringify(schema.const)}`);
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push(`${path} must be >= ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      errors.push(`${path} must be <= ${schema.maximum}`);
    }
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      errors.push(`${path} must be > ${schema.exclusiveMinimum}`);
    }
  }

  if (typeOf(value) === "object") {
    const props = schema.properties || {};
    for (const key of schema.required || []) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) {
        errors.push(`${path}.${key} is required`);
      }
    }
    for (const [key, child] of Object.entries(value)) {
      if (props[key]) {
        errors.push(...validateAgainstSchema(child, props[key], `${path}.${key}`));
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}.${key} is not allowed`);
      } else if (
        schema.additionalProperties &&
        typeof schema.additionalProperties === "object"
      ) {
        errors.push(
          ...validateAgainstSchema(child, schema.additionalProperties, `${path}.${key}`),
        );
      }
    }
  }

  if (typeOf(value) === "array" && schema.items) {
    value.forEach((item, i) => {
      errors.push(...validateAgainstSchema(item, schema.items, `${path}[${i}]`));
    });
  }

  return errors;
}

export function validateToolArguments(tool, args) {
  const value = args === undefined || args === null ? {} : args;
  if (typeOf(value) !== "object") {
    return { ok: false, errors: ["arguments must be an object"] };
  }
  const errors = validateAgainstSchema(value, tool.inputSchema || { type: "object" });
  if (tool.name === "gpu_price_history") {
    const hasFrom = typeof value.from === "string" && value.from.length > 0;
    const hasTo = typeof value.to === "string" && value.to.length > 0;
    if (hasFrom !== hasTo) {
      errors.push("$.from and $.to must be sent together");
    }
  }
  if (tool.name === "pjm_load_hourly_history" && value.subregions !== undefined) {
    if (value.subregions !== "all" && !Array.isArray(value.subregions)) {
      errors.push('$.subregions must be "all" or an array of EIA-930 codes');
    }
  }
  if (tool.name === "option_price" || tool.name === "option_implied_vol") {
    const hasT = value.timeToExpiry !== undefined && value.timeToExpiry !== null;
    const hasExp = typeof value.expiration === "string" && value.expiration.length > 0;
    if (!hasT && !hasExp) {
      errors.push("$.timeToExpiry or $.expiration is required");
    }
    if (hasT && hasExp) {
      errors.push("$.timeToExpiry and $.expiration are mutually exclusive");
    }
  }
  return { ok: errors.length === 0, errors };
}

export function fixHint(tool, errors) {
  const example =
    tool.inputSchema?.properties &&
    Object.fromEntries(
      Object.entries(tool.inputSchema.properties)
        .filter(([, spec]) => spec.example !== undefined)
        .map(([k, spec]) => [k, spec.example]),
    );
  const exampleText =
    example && Object.keys(example).length
      ? ` Example: ${JSON.stringify(example)}.`
      : " This tool takes no required arguments.";
  return `${errors.join("; ")}.${exampleText}`;
}
