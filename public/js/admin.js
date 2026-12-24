document.addEventListener("DOMContentLoaded", () => {
  // Sidebar navigation & section tabs
  const validSections = new Set(["overview", "products", "admins", "api-keys"]);
  const sections = document.querySelectorAll(".admin-section[data-section]");
  const navButtons = document.querySelectorAll("[data-nav-target]");
  const breadcrumbTitle = document.getElementById("breadcrumbCurrent");
  const sidebar = document.getElementById("sidebar");
  const sidebarOverlay = document.getElementById("sidebarOverlay");
  const sidebarToggle = document.getElementById("sidebarToggle");
  const sidebarClose = document.getElementById("sidebarClose");

  function closeSidebar() {
    sidebar?.classList.remove("open");
    sidebarOverlay?.classList.remove("open");
  }

  function showSection(name, updateHash = true) {
    const target = validSections.has(name) ? name : "overview";

    sections.forEach((sec) => {
      sec.classList.toggle("active", sec.dataset.section === target);
    });

    let activeLabel = "";
    navButtons.forEach((btn) => {
      const isMatch = btn.dataset.navTarget === target;
      if (btn.classList.contains("side-link")) {
        btn.classList.toggle("active", isMatch);
        if (isMatch) {
          activeLabel = btn.dataset.label || btn.textContent.trim();
        }
      }
    });

    if (breadcrumbTitle && activeLabel) {
      breadcrumbTitle.textContent = activeLabel;
    }

    if (updateHash && window.location.hash !== `#${target}`) {
      history.replaceState(null, "", `#${target}`);
    }

    closeSidebar();
  }

  navButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      showSection(btn.dataset.navTarget);
    });
  });

  const serverInitial = document.body.dataset.initialSection || "overview";
  const hashSection = window.location.hash.replace("#", "");
  showSection(validSections.has(hashSection) ? hashSection : serverInitial, false);

  window.addEventListener("hashchange", () => {
    const next = window.location.hash.replace("#", "");
    if (validSections.has(next)) showSection(next, false);
  });

  sidebarToggle?.addEventListener("click", () => {
    sidebar?.classList.toggle("open");
    sidebarOverlay?.classList.toggle("open");
  });

  sidebarOverlay?.addEventListener("click", closeSidebar);
  sidebarClose?.addEventListener("click", closeSidebar);

  // Clear optional date/time fields
  document.querySelectorAll("button[data-clear-target]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.dataset.clearTarget || "");
      if (target) target.value = "";
    });
  });

  // Custom image upload previews
  function renderUploadPreviews(input) {
    const containerId = input.dataset.uploadPreview;
    const container = containerId ? document.getElementById(containerId) : null;
    if (!container) return;

    const files = Array.from(input.files || []);
    container.innerHTML = "";

    if (!files.length) {
      container.hidden = true;
      return;
    }

    container.hidden = false;
    const selectedLabel = container.dataset.selectedLabel || "selected";

    files.slice(0, 8).forEach((file) => {
      const item = document.createElement("div");
      item.className = "upload-preview-item";
      const img = document.createElement("img");
      img.src = URL.createObjectURL(file);
      img.alt = file.name;
      img.onload = () => URL.revokeObjectURL(img.src);
      item.appendChild(img);
      container.appendChild(item);
    });

    const count = document.createElement("span");
    count.className = "upload-count";
    count.textContent = `${files.length} ${selectedLabel}`;
    container.appendChild(count);
  }

  document.querySelectorAll("input[data-upload-preview]").forEach((input) => {
    input.addEventListener("change", () => renderUploadPreviews(input));
  });

  function isoToLocalDatetimeInput(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // Dismissible alerts/toasts
  document.querySelectorAll(".toast-close").forEach((btn) => {
    btn.addEventListener("click", () => {
      btn.closest(".ptero-alert")?.remove();
    });
  });

  document.querySelectorAll(".ptero-alert[data-autohide]").forEach((alert) => {
    window.setTimeout(() => alert.remove(), 5500);
  });

  // Quick product table search
  const productSearch = document.getElementById("adminProductSearch");
  const productRows = document.querySelectorAll("#adminProductsTable tbody tr[data-search]");

  productSearch?.addEventListener("input", () => {
    const q = productSearch.value.trim().toLowerCase();
    productRows.forEach((row) => {
      row.hidden = Boolean(q) && !(row.dataset.search || "").includes(q);
    });
  });

  // Copy API key button
  document.querySelectorAll("button[data-copy-target]").forEach((button) => {
    button.addEventListener("click", async () => {
      const targetId = button.dataset.copyTarget;
      const input = targetId ? document.getElementById(targetId) : null;
      if (!input) return;

      const original = button.textContent;
      const copied = button.dataset.copiedLabel || "Copied!";

      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(input.value);
        } else {
          input.select();
          document.execCommand("copy");
        }
        button.textContent = copied;
        window.setTimeout(() => {
          button.textContent = original;
        }, 1800);
      } catch {
        input.select();
      }
    });
  });

  // Edit Product Modal
  const editModal = document.getElementById("editProductModal");
  const editForm = document.getElementById("editProductForm");
  const editTitle = document.getElementById("edit-title");
  const editCategory = document.getElementById("edit-category");
  const editTag = document.getElementById("edit-tag");
  const editDescription = document.getElementById("edit-description");
  const editPrice = document.getElementById("edit-price");
  const editDiscount = document.getElementById("edit-discount");
  const editDiscountEndsAt = document.getElementById("edit-discount-ends-at");
  const editImagesWrap = document.getElementById("editExistingImagesWrap");
  const editImagesGrid = document.getElementById("editExistingImages");
  const editFileInput = document.getElementById("edit-images");

  function closeEditModal() {
    editModal?.classList.remove("open");
    if (editFileInput) {
      editFileInput.value = "";
      renderUploadPreviews(editFileInput);
    }
  }

  document.querySelectorAll("[data-edit-product]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!editModal || !editForm) return;
      const id = btn.dataset.id || "";
      editForm.action = `/admin/products/${encodeURIComponent(id)}/update`;
      if (editTitle) editTitle.value = btn.dataset.title || "";
      if (editCategory) editCategory.value = btn.dataset.category || "";
      if (editTag) editTag.value = btn.dataset.tag || "";
      if (editDescription) editDescription.value = btn.dataset.description || "";
      if (editPrice) editPrice.value = btn.dataset.price || "0";
      if (editDiscount) editDiscount.value = btn.dataset.discount || "0";
      if (editDiscountEndsAt) {
        editDiscountEndsAt.value = isoToLocalDatetimeInput(btn.dataset.discountEndsAt || "");
      }

      let images = [];
      try {
        images = JSON.parse(btn.dataset.images || "[]");
      } catch {
        images = [];
      }

      if (editImagesGrid && editImagesWrap) {
        editImagesGrid.innerHTML = "";
        if (images.length) {
          editImagesWrap.hidden = false;
          images.forEach((src) => {
            const label = document.createElement("label");
            label.className = "remove-image-item";

            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.name = "removeImages";
            checkbox.value = src;

            const img = document.createElement("img");
            img.src = src;
            img.alt = btn.dataset.title || "Product image";

            label.appendChild(checkbox);
            label.appendChild(img);
            editImagesGrid.appendChild(label);
          });
        } else {
          editImagesWrap.hidden = true;
        }
      }

      editModal.classList.add("open");
      editTitle?.focus();
    });
  });

  document.querySelectorAll("[data-close-edit]").forEach((btn) => {
    btn.addEventListener("click", closeEditModal);
  });

  editModal?.addEventListener("click", (e) => {
    if (e.target === editModal) closeEditModal();
  });

  // Custom Confirmation Modal (for Delete, Add, Edit, Revoke, Logout)
  const confirmModal = document.getElementById("confirmModal");
  const confirmCard = document.getElementById("confirmModalCard");
  const confirmTitle = document.getElementById("confirmModalTitle");
  const confirmMessage = document.getElementById("confirmModalMessage");
  const confirmAccept = document.getElementById("confirmModalAccept");
  let pendingForm = null;

  function closeConfirmModal() {
    confirmModal?.classList.remove("open");
    pendingForm = null;
  }

  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (!form.hasAttribute("data-confirm")) return;

    // Require at least one API key permission before opening confirm modal
    if (form.id === "createApiKeyForm") {
      const checked = form.querySelectorAll('input[name="permissions"]:checked').length;
      const errBox = document.getElementById("apiPermError");
      if (checked === 0) {
        event.preventDefault();
        if (errBox) errBox.hidden = false;
        return;
      }
      if (errBox) errBox.hidden = true;
    }

    if (form.dataset.confirmed === "true") {
      delete form.dataset.confirmed;
      return;
    }

    event.preventDefault();

    if (!confirmModal || !confirmCard || !confirmAccept) {
      return;
    }

    pendingForm = form;

    const variant = form.dataset.confirmVariant || "primary";
    confirmCard.classList.remove("danger", "warning", "primary");
    confirmCard.classList.add(variant);

    if (confirmTitle) {
      confirmTitle.textContent =
        form.dataset.confirmTitle || confirmTitle.dataset.defaultTitle || "Confirm Action";
    }

    if (confirmMessage) {
      confirmMessage.textContent = form.dataset.confirm || "";
    }

    confirmAccept.classList.remove("btn-primary", "btn-danger", "btn-warning");
    if (variant === "danger") confirmAccept.classList.add("btn-danger");
    else if (variant === "warning") confirmAccept.classList.add("btn-warning");
    else confirmAccept.classList.add("btn-primary");

    confirmAccept.textContent =
      form.dataset.confirmLabel || confirmAccept.dataset.defaultLabel || "Confirm";

    confirmModal.classList.add("open");
    confirmAccept.focus();
  });

  confirmAccept?.addEventListener("click", () => {
    if (!pendingForm) return;
    const formToSubmit = pendingForm;
    closeConfirmModal();
    formToSubmit.dataset.confirmed = "true";
    if (typeof formToSubmit.requestSubmit === "function") {
      formToSubmit.requestSubmit();
    } else {
      formToSubmit.submit();
    }
  });

  document.querySelectorAll("[data-close-confirm]").forEach((btn) => {
    btn.addEventListener("click", closeConfirmModal);
  });

  confirmModal?.addEventListener("click", (e) => {
    if (e.target === confirmModal) closeConfirmModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (confirmModal?.classList.contains("open")) closeConfirmModal();
      else if (editModal?.classList.contains("open")) closeEditModal();
      else closeSidebar();
    }
  });
});
