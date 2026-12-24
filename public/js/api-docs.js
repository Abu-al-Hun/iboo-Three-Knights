document.addEventListener("DOMContentLoaded", async () => {
  let origin = window.location.origin;

  try {
    const res = await fetch("/api/v1/meta");
    if (res.ok) {
      const meta = await res.json();
      if (meta && typeof meta.siteUrl === "string" && meta.siteUrl.trim()) {
        origin = meta.siteUrl.replace(/\/+$/, "");
      }
    }
  } catch {
    // Fall back to window.location.origin
  }

  const baseUrlText = `${origin}/api/v1`;

  document.querySelectorAll("[data-base-url]").forEach((el) => {
    el.textContent = baseUrlText;
  });

  document.querySelectorAll("pre").forEach((pre) => {
    if (pre.textContent.includes("http://localhost:3000")) {
      pre.textContent = pre.textContent.replaceAll("http://localhost:3000", origin);
    }
  });

  document.querySelectorAll("[data-code-group]").forEach((panel) => {
    const tabs = panel.querySelectorAll(".code-tab[data-lang]");
    const blocks = panel.querySelectorAll("pre[data-lang]");

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const lang = tab.dataset.lang;
        tabs.forEach((t) => t.classList.toggle("active", t === tab));
        blocks.forEach((b) => {
          b.hidden = b.dataset.lang !== lang;
        });
      });
    });
  });

  document.querySelectorAll(".copy-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      let text = "";
      const targetId = btn.dataset.copyTarget;

      if (targetId) {
        const target = document.getElementById(targetId);
        text = target ? target.textContent.trim() : "";
      } else {
        const panel = btn.closest(".code-panel");
        const visiblePre = panel?.querySelector("pre:not([hidden])");
        text = visiblePre ? visiblePre.textContent.trim() : "";
      }

      if (!text) return;
      const original = btn.textContent;

      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
        } else {
          const temp = document.createElement("textarea");
          temp.value = text;
          document.body.appendChild(temp);
          temp.select();
          document.execCommand("copy");
          temp.remove();
        }
        btn.textContent = "Copied!";
        window.setTimeout(() => {
          btn.textContent = original;
        }, 1600);
      } catch {
        btn.textContent = "Copy failed";
        window.setTimeout(() => {
          btn.textContent = original;
        }, 1600);
      }
    });
  });
});
