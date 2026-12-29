document.addEventListener("DOMContentLoaded", () => {
  // Mobile navigation
  const menuToggle = document.getElementById("menuToggle");
  const navLinks = document.getElementById("navLinks");

  if (menuToggle && navLinks) {
    menuToggle.addEventListener("click", () => {
      navLinks.classList.toggle("active");
      menuToggle.textContent = navLinks.classList.contains("active") ? "✕" : "☰";
    });
  }

  // Confirm dialogs for forms (CSP-safe replacement for inline onsubmit)
  document.querySelectorAll("form[data-confirm]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      const message = form.getAttribute("data-confirm");
      if (message && !window.confirm(message)) {
        event.preventDefault();
      }
    });
  });

  // Clipboard copy buttons (CSP-safe replacement for inline onclick)
  document.querySelectorAll("button[data-copy-target]").forEach((button) => {
    button.addEventListener("click", async () => {
      const targetId = button.getAttribute("data-copy-target");
      const input = targetId ? document.getElementById(targetId) : null;
      if (!input) return;

      const originalLabel = button.textContent;
      const copiedLabel = button.getAttribute("data-copied-label") || "Copied!";

      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(input.value);
        } else {
          input.select();
          document.execCommand("copy");
        }
        button.textContent = copiedLabel;
        window.setTimeout(() => {
          button.textContent = originalLabel;
        }, 1800);
      } catch {
        input.select();
      }
    });
  });

  // Product search and filtering
  const searchInput = document.getElementById("searchInput");
  const categoryFilter = document.getElementById("categoryFilter");
  const sortFilter = document.getElementById("sortFilter");
  const productsGrid = document.getElementById("productsGrid");
  const resultsCount = document.getElementById("resultsCount");
  const emptyState = document.getElementById("emptyState");

  if (!productsGrid) return;

  const products = Array.from(productsGrid.querySelectorAll(".product-card"));

  function filterProducts() {
    const search = (searchInput?.value || "").toLowerCase().trim();
    const category = categoryFilter?.value || "all";
    const sorting = sortFilter?.value || "default";

    const filtered = products.filter((product) => {
      const name = (product.dataset.name || "").toLowerCase();
      const productCategory = product.dataset.category || "";

      return (
        (name.includes(search) || productCategory.toLowerCase().includes(search)) &&
        (category === "all" || productCategory === category)
      );
    });

    if (sorting === "low") {
      filtered.sort(
        (a, b) => Number(a.dataset.price || 0) - Number(b.dataset.price || 0),
      );
    } else if (sorting === "high") {
      filtered.sort(
        (a, b) => Number(b.dataset.price || 0) - Number(a.dataset.price || 0),
      );
    } else if (sorting === "name") {
      filtered.sort((a, b) =>
        (a.dataset.name || "").localeCompare(b.dataset.name || ""),
      );
    }

    products.forEach((product) => {
      product.hidden = true;
    });

    filtered.forEach((product) => {
      product.hidden = false;
      productsGrid.appendChild(product);
    });

    if (resultsCount) {
      resultsCount.textContent = String(filtered.length);
    }

    if (emptyState) {
      emptyState.hidden = filtered.length !== 0;
    }
  }

  searchInput?.addEventListener("input", filterProducts);
  categoryFilter?.addEventListener("change", filterProducts);
  sortFilter?.addEventListener("change", filterProducts);
});
