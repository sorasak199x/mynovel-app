(() => {
  const report = text => {
    if (top.recordFailure) top.recordFailure(text);
  };
  window.addEventListener(
    "error",
    ev => {
      if (ev.message)
        report(ev.message + " at " + ev.filename + ":" + ev.lineno + " " + (ev.error?.stack || "").slice(0, 450));
      else if (ev.target?.src || ev.target?.href) report("Asset failed: " + (ev.target.src || ev.target.href));
    },
    true
  );
  window.addEventListener("unhandledrejection", ev =>
    report("Unhandled rejection " + (ev.reason?.stack || ev.reason))
  );
  document.addEventListener("securitypolicyviolation", ev => report("CSP: " + ev.blockedURI));
  const original = console.error;
  console.error = (...args) => {
    report("console.error " + args.join(" "));
    original(...args);
  };
  window.alert = text => report("alert " + text);
  const fetchLocal = window.fetch;
  window.fetch = (url, ...args) => {
    const u = new URL(url.url || url, location.href);
    if (u.origin !== location.origin) {
      report("Attempted external request");
      throw new Error("Not allowed");
    }
    if (u.pathname === "/api/chat") {
      top.posts++;
      const { message } = JSON.parse(args[0].body);
      if (message === "late A" || message === "hold B") {
        // Intentionally ignore abort. Even a stale transport callback must be harmless.
        return new Promise(resolve => {
          (window.heldReplies ??= {})[message] = () => resolve(Response.json({ reply: "answer " + message }));
        });
      }
    }
    return fetchLocal.call(window, url, ...args);
  };
})();
