/* AccessibleMCP benchmark fixture harness (spec §2.4, decision 0002).
 *
 * - Installs the versioned benchmark handshake marker FIRST.
 * - Always installs the simulated registry, labeled Simulated WebMCP.
 * - If a native WebMCP API is present (either known location), registers the
 *   same tools natively too. Simulated traces are never native evidence.
 * - Sets document.documentElement[data-ready="true"] once tools are registered.
 */
(function () {
  "use strict";

  window.__accessiblemcpBenchmark = { name: "accessiblemcp-benchmark", schemaVersion: "1.0.0" };

  var tools = window.__accessiblemcpFixtureTools || [];

  var simulated = {
    getTools: function () {
      return tools.map(function (t) {
        return {
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          outputSchema: t.outputSchema,
        };
      });
    },
    executeTool: function (name, args) {
      var t = tools.find(function (x) { return x.name === name; });
      if (!t) throw new Error("tool not found: " + name);
      return t.execute(args);
    },
  };
  window.__accessiblemcpSimulated = simulated;

  function nativeMc() {
    var d = window.document["modelContext"];
    if (d) return d;
    var n = window.navigator["modelContext"];
    return n || null;
  }

  function ready() {
    document.documentElement.setAttribute("data-ready", "true");
  }

  function registerNative() {
    var mc = nativeMc();
    if (!mc || typeof mc.registerTool !== "function") return false;
    tools.forEach(function (t) {
      mc.registerTool({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        outputSchema: t.outputSchema,
        execute: t.execute,
      });
    });
    return true;
  }

  try {
    registerNative();
  } catch (e) {
    /* registration failure is reported by the probe, not swallowed silently */
    window.__accessiblemcpRegistrationError = String(e);
  }
  ready();
})();
