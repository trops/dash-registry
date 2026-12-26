import { describe, expect, it } from "vitest";
import { connectionErrors, runsText } from "./connectionRules";

const orders = {
  server: {
    kind: "package",
    runner: "npx",
    package: "@trops/orders-mcp",
    args: ["--store", "{{store}}"],
    env: { ORDERS_API_KEY: "apiKey" },
  },
  fields: [
    { key: "apiKey", label: "API key", secret: true, required: true },
    { key: "store", label: "Store name", required: true },
  ],
  tools: ["list_orders", "get_order"],
};
const url = (server: object, fields: unknown[] = []) =>
  connectionErrors({ server: { kind: "url", ...server }, fields }).join(" ");
const pkg = (server: object) =>
  connectionErrors({
    ...orders,
    server: { ...orders.server, ...server },
  }).join(" ");

describe("connectionErrors", () => {
  it("accepts a package and a company's address", () => {
    expect(connectionErrors(orders)).toEqual([]);
    expect(
      url(
        {
          url: "https://mcp.acme.com/mcp",
          headers: { Authorization: "Bearer {{token}}" },
        },
        [{ key: "token", label: "Your key", secret: true }],
      ),
    ).toBe("");
  });

  it("accepts a pinned version, a command and a browser sign-in", () => {
    expect(pkg({ package: "@trops/orders-mcp@1.2.0" })).toBe("");
    expect(
      pkg({ runner: "uvx", package: "orders==1.2.0", command: "orders-mcp" }),
    ).toBe("");
    expect(pkg({ command: "sh -c" })).toMatch(/program's name/);
    const at = "https://mcp.acme.com/mcp";
    expect(url({ url: at, oauth: { scopes: "read" } })).toBe("");
    expect(url({ url: at, oauth: { clientSecret: "abc" } })).toMatch(
      /must be fields/,
    );
  });

  it("refuses what only one computer can run or reach", () => {
    expect(pkg({ package: "/Users/me/orders.js" })).toMatch(/published/);
    expect(pkg({ package: "./orders" })).toMatch(/published/);
    expect(pkg({ runner: "node" })).toMatch(/npx or uvx/);
    for (const host of ["localhost:3000", "127.0.0.1", "[::1]", "nas.local"]) {
      expect(url({ url: `https://${host}/mcp` })).toMatch(/one computer/);
    }
    expect(url({ url: "http://mcp.acme.com" })).toMatch(/https/);
  });

  it("takes each person's own server's address as a field", () => {
    const fields = [{ key: "url", label: "Address" }];
    expect(url({ url: "{{url}}/mcp" }, fields)).toBe("");
    expect(url({ url: "https://{{url}}/mcp" }, fields)).toBe("");
    expect(url({ url: "{{other}}/mcp" }, fields)).not.toBe("");
  });

  it("refuses values where a field belongs", () => {
    expect(url({ url: "https://me:pw@mcp.acme.com" })).toMatch(/password/);
    expect(
      url({
        url: "https://mcp.acme.com",
        headers: { Authorization: "Bearer abc" },
      }),
    ).toMatch(/must be a field/);
    expect(
      connectionErrors({
        ...orders,
        fields: [{ ...orders.fields[0], value: "abc" }, orders.fields[1]],
      }).join(" "),
    ).toMatch(/can't hold "value"/);
  });

  it("refuses variables that change how a program starts", () => {
    for (const name of ["NODE_OPTIONS", "PATH", "DYLD_INSERT_LIBRARIES"]) {
      expect(pkg({ env: { [name]: "apiKey" } })).toMatch(`can't set ${name}`);
    }
  });

  it("names the fields it uses but doesn't ask for", () => {
    expect(connectionErrors({ ...orders, fields: [] }).join(" ")).toMatch(
      /missing store, apiKey/,
    );
  });
});

it("runsText is one line", () => {
  expect(runsText(orders as never)).toBe(
    "npx @trops/orders-mcp --store {{store}}",
  );
});
