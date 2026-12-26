/**
 * What a connection package may say (mcp-providers PRD, "Publishing a
 * connection of your own"): how to start or reach a server, the fields each
 * person fills in, and its tool names. Never a value someone filled in. The
 * app checks the same again before it uses one.
 */
// A published package, at one version if it says so (@1.2.0 or ==1.2.0).
const PACKAGE =
  /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*((@|==)[0-9A-Za-z][\w.-]*)?$/;
const COMMAND = /^[A-Za-z0-9][\w.-]{0,79}$/;
const FIELD_KEY = /^[A-Za-z][A-Za-z0-9_]{0,59}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/;
// Variables that change how a program is started, not what it's told.
const UNSAFE_ENV =
  /^(PATH|HOME|SHELL|IFS|ENV|BASH_ENV|NODE_|NPM_|UV_|PIP|PYTHON|LD_|DYLD_|ELECTRON_|GIT_|SSH_|HTTPS?_PROXY|ALL_PROXY|SSL_)/i;
// A header's value: a field, after "Bearer " or another scheme at most.
const HEADER_VALUE = /^([A-Za-z]+ )?\{\{[A-Za-z][A-Za-z0-9_]{0,59}\}\}$/;
const ONE_FIELD = /^\{\{[A-Za-z][A-Za-z0-9_]{0,59}\}\}$/;
const FIELD_USE = /\{\{([^{}]*)\}\}/g;
const MAX_FIELDS = 20;
const MAX_ARGS = 30;
const MAX_TOOLS = 500;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max;

/** An address only the computer (or home) it was written on can reach. */
function isLocalHost(host: string): boolean {
  const h = host
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  return (
    h === "localhost" ||
    /\.(localhost|local)$/.test(h) ||
    /^127\./.test(h) ||
    ["0.0.0.0", "::", "::1"].includes(h) ||
    h.startsWith("::ffff:")
  );
}

/** What's wrong with an address, or null. */
function urlProblem(value: unknown): string | null {
  if (!text(value, 500)) return "is required";
  let url: URL;
  try {
    // "{{url}}/mcp": each person's own server, its address asked for.
    url = new URL(
      value.replace(/^\{\{[^{}]+\}\}/, "https://x").replace(FIELD_USE, "x"),
    );
  } catch {
    return "must be a web address";
  }
  if (url.protocol !== "https:") return "must start with https://";
  if (url.username || url.password) return "can't hold a user name or password";
  if (isLocalHost(url.hostname)) return "is only reachable on one computer";
  return null;
}

/** Everything wrong with a connection package's "connection". */
export function connectionErrors(connection: unknown): string[] {
  if (!isRecord(connection)) return ['Connection packages need "connection"'];
  const errors: string[] = [];
  const { server, fields = [], tools = [] } = connection;

  const keys = new Set<string>();
  if (!Array.isArray(fields) || fields.length > MAX_FIELDS) {
    errors.push(`"connection.fields" must list at most ${MAX_FIELDS} fields`);
  } else {
    fields.forEach((f, i) => {
      const at = `connection.fields[${i}]`;
      if (!isRecord(f) || typeof f.key !== "string" || !FIELD_KEY.test(f.key)) {
        errors.push(`${at}.key must start with a letter`);
        return;
      }
      if (keys.has(f.key)) errors.push(`${at}.key "${f.key}" is a duplicate`);
      keys.add(f.key);
      if (!text(f.label, 80)) errors.push(`${at}.label is required`);
      const extra = Object.keys(f).filter(
        (k) => !["key", "label", "secret", "required"].includes(k),
      );
      if (extra.length) {
        errors.push(
          `${at} can't hold ${extra.map((k) => `"${k}"`).join(", ")}`,
        );
      }
    });
  }
  if (
    !Array.isArray(tools) ||
    tools.length > MAX_TOOLS ||
    tools.some((t) => !text(t, 200))
  ) {
    errors.push(`"connection.tools" must list at most ${MAX_TOOLS} tool names`);
  }

  if (!isRecord(server)) {
    errors.push('"connection.server" is required');
    return errors;
  }
  const used: string[] = [];
  const uses = (v: string) => {
    v.replace(FIELD_USE, (_all, key) => {
      used.push(key);
      return "";
    });
  };
  if (server.kind === "package") {
    if (server.runner !== "npx" && server.runner !== "uvx") {
      errors.push('"connection.server.runner" must be npx or uvx');
    }
    if (!text(server.package, 214) || !PACKAGE.test(server.package)) {
      errors.push('"connection.server.package" must be a published package');
    }
    // The program to run, when it isn't named after its package.
    if (
      server.command !== undefined &&
      (typeof server.command !== "string" || !COMMAND.test(server.command))
    ) {
      errors.push('"connection.server.command" must be a program\'s name');
    }
    const args = server.args ?? [];
    if (
      !Array.isArray(args) ||
      args.length > MAX_ARGS ||
      args.some((a) => typeof a !== "string" || a.length > 300)
    ) {
      errors.push(
        `"connection.server.args" must list at most ${MAX_ARGS} arguments`,
      );
    } else {
      args.forEach(uses);
    }
    const env = server.env ?? {};
    if (!isRecord(env)) {
      errors.push('"connection.server.env" must map variables to fields');
    } else {
      for (const [name, key] of Object.entries(env)) {
        if (!ENV_NAME.test(name) || UNSAFE_ENV.test(name)) {
          errors.push(`"connection.server.env" can't set ${name}`);
        }
        used.push(String(key));
      }
    }
  } else if (server.kind === "url") {
    const why = urlProblem(server.url);
    if (why) errors.push(`"connection.server.url" ${why}`);
    else uses(server.url as string);
    const headers = server.headers ?? {};
    if (!isRecord(headers)) {
      errors.push('"connection.server.headers" must map headers to fields');
    } else {
      for (const [name, value] of Object.entries(headers)) {
        if (
          !/^[A-Za-z0-9-]{1,80}$/.test(name) ||
          typeof value !== "string" ||
          !HEADER_VALUE.test(value)
        ) {
          errors.push(
            `"connection.server.headers.${name}" must be a field, like "Bearer {{apiKey}}"`,
          );
        } else {
          uses(value);
        }
      }
    }
    // Signed in to in the browser.
    if (server.oauth !== undefined) {
      if (!isRecord(server.oauth)) {
        errors.push('"connection.server.oauth" must be an object');
      } else {
        const { scopes, clientId, clientSecret } = server.oauth;
        if (
          scopes !== undefined &&
          (typeof scopes !== "string" || scopes.length > 500)
        ) {
          errors.push('"connection.server.oauth.scopes" must be text');
        }
        for (const v of [clientId, clientSecret]) {
          if (v === undefined) continue;
          if (typeof v !== "string" || !ONE_FIELD.test(v)) {
            errors.push(
              '"connection.server.oauth" client settings must be fields',
            );
          } else {
            uses(v);
          }
        }
      }
    }
  } else {
    errors.push('"connection.server.kind" must be "package" or "url"');
  }
  const unknown = used.filter((k, i) => !keys.has(k) && used.indexOf(k) === i);
  if (unknown.length) {
    errors.push(`"connection.fields" is missing ${unknown.join(", ")}`);
  }
  return errors;
}

export interface ConnectionSummary {
  server: {
    kind: "package" | "url";
    runner?: "npx" | "uvx";
    package?: string;
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
    oauth?: { scopes?: string; clientId?: string; clientSecret?: string };
  };
  fields?: Array<{
    key: string;
    label: string;
    secret?: boolean;
    required?: boolean;
  }>;
  tools?: string[];
}

/** What it runs or reaches, as one line. */
export function runsText({ server }: ConnectionSummary): string {
  return server.kind === "url"
    ? server.url || ""
    : [server.runner, server.package, server.command, ...(server.args || [])]
        .filter(Boolean)
        .join(" ");
}
