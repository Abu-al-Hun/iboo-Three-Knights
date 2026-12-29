document.addEventListener("DOMContentLoaded", () => {
  const validSections = new Set([
    "overview",
    "products",
    "add-subscriber",
    "subscriptions",
    "admins",
    "api-keys",
    "settings",
  ]);
  const sections = document.querySelectorAll(".admin-section[data-section]");
  const navButtons = document.querySelectorAll("[data-nav-target]");
  const breadcrumbTitle = document.getElementById("breadcrumbCurrent");
  const sidebar = document.getElementById("sidebar");
  const sidebarOverlay = document.getElementById("sidebarOverlay");
  const sidebarToggle = document.getElementById("sidebarToggle");
  const sidebarClose = document.getElementById("sidebarClose");

  const allowedSections = new Set(
    Array.from(sections).map((s) => s.dataset.section),
  );

  function closeSidebar() {
    sidebar?.classList.remove("open");
    sidebarOverlay?.classList.remove("open");
  }

  function showSection(name, updateHash = true) {
    let target = validSections.has(name) ? name : "overview";
    if (!allowedSections.has(target)) {
      target = sections[0]?.dataset.section || "overview";
    }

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
  showSection(
    validSections.has(hashSection) && allowedSections.has(hashSection)
      ? hashSection
      : serverInitial,
    false,
  );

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

  // Dismissible alerts/toasts
  document.querySelectorAll(".toast-close").forEach((btn) => {
    btn.addEventListener("click", () => {
      btn.closest(".ptero-alert")?.remove();
    });
  });

  document.querySelectorAll(".ptero-alert[data-autohide]").forEach((alert) => {
    window.setTimeout(() => alert.remove(), 5500);
  });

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

  // Quick product table search
  const productSearch = document.getElementById("adminProductSearch");
  const productRows = document.querySelectorAll("#adminProductsTable tbody tr[data-search]");
  productSearch?.addEventListener("input", () => {
    const q = productSearch.value.trim().toLowerCase();
    productRows.forEach((row) => {
      row.hidden = Boolean(q) && !(row.dataset.search || "").includes(q);
    });
  });

  // Quick subscriber table search
  const subSearch = document.getElementById("adminSubscriberSearch");
  const subRows = document.querySelectorAll("#adminSubscribersTable tbody tr[data-search]");
  subSearch?.addEventListener("input", () => {
    const q = subSearch.value.trim().toLowerCase();
    subRows.forEach((row) => {
      row.hidden = Boolean(q) && !(row.dataset.search || "").includes(q);
    });
  });

  // Copy helpers (input target or literal text)
  async function copyText(text) {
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
  }

  document.querySelectorAll("button[data-copy-target]").forEach((button) => {
    button.addEventListener("click", async () => {
      const input = document.getElementById(button.dataset.copyTarget || "");
      if (!input) return;
      const original = button.textContent;
      try {
        await copyText(input.value);
        button.textContent = button.dataset.copiedLabel || "Copied!";
        window.setTimeout(() => {
          button.textContent = original;
        }, 1800);
      } catch {
        input.select();
      }
    });
  });

  document.querySelectorAll("button[data-copy-text]").forEach((button) => {
    button.addEventListener("click", async () => {
      const text = button.dataset.copyText || "";
      if (!text) return;
      const original = button.textContent;
      try {
        await copyText(text);
        button.textContent = button.dataset.copiedLabel || "Copied!";
        window.setTimeout(() => {
          button.textContent = original;
        }, 1800);
      } catch {
        // ignore
      }
    });
  });

  // Discord User Lookup (Subscribers) — Auto-fetch on ID input/paste + manual refresh
  function bindDiscordLookup(buttonId, inputId, statusId, previewId, fields) {
    const btn = document.getElementById(buttonId);
    const input = document.getElementById(inputId);
    const status = document.getElementById(statusId);
    const preview = document.getElementById(previewId);
    if (!input) return;

    let lastFetchedId = "";
    let debounceTimer = null;

    async function doLookup(force = false) {
      const id = input.value.trim();
      if (!/^\d{17,20}$/.test(id)) {
        if (force && status) {
          status.hidden = false;
          status.className = "ptero-alert error";
          status.textContent = "Invalid Discord User ID. Expected 17-20 digits.";
        }
        return;
      }

      if (!force && id === lastFetchedId) return;
      lastFetchedId = id;

      const original = btn ? btn.textContent : "";
      if (btn) {
        btn.disabled = true;
        btn.textContent = btn.dataset.loadingLabel || "Fetching...";
      }
      if (status) status.hidden = true;

      try {
        const res = await fetch(`/admin/discord/lookup/${encodeURIComponent(id)}`);
        const data = await res.json();

        if (data.ok) {
          const nameEl = document.getElementById(fields.displayName);
          const userEl = document.getElementById(fields.username);
          const avatarEl = document.getElementById(fields.avatar);
          if (nameEl) nameEl.value = data.displayName || data.username || id;
          if (userEl) userEl.value = data.username || "";
          if (avatarEl) avatarEl.value = data.avatar || "";

          if (preview) {
            preview.hidden = false;
            preview.innerHTML = "";
            const img = document.createElement("img");
            img.src = data.avatar || "";
            img.alt = data.displayName || id;
            const info = document.createElement("div");
            const strong = document.createElement("strong");
            strong.textContent = data.displayName || data.username || id;
            const small = document.createElement("small");
            small.textContent = data.username ? `@${data.username} · ${id}` : id;
            info.appendChild(strong);
            info.appendChild(small);
            preview.appendChild(img);
            preview.appendChild(info);
          }
        } else {
          lastFetchedId = "";
          if (data.avatar) {
            const avatarEl = document.getElementById(fields.avatar);
            if (avatarEl) avatarEl.value = data.avatar;
          }
          if (status) {
            status.hidden = false;
            status.className = "ptero-alert warning";
            status.textContent = data.message || "Could not fetch Discord user.";
          }
        }
      } catch {
        lastFetchedId = "";
        if (status) {
          status.hidden = false;
          status.className = "ptero-alert error";
          status.textContent = "Failed to reach lookup endpoint.";
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = original;
        }
      }
    }

    btn?.addEventListener("click", () => doLookup(true));

    input.addEventListener("input", () => {
      window.clearTimeout(debounceTimer);
      const id = input.value.trim();
      if (/^\d{17,20}$/.test(id)) {
        debounceTimer = window.setTimeout(() => doLookup(false), 350);
      }
    });

    input.addEventListener("paste", () => {
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => doLookup(false), 120);
    });
  }

  bindDiscordLookup(
    "subFetchDiscordBtn",
    "sub-discord-id",
    "subLookupStatus",
    "subDiscordPreview",
    {
      displayName: "sub-display-name",
      username: "sub-username",
      avatar: "sub-avatar",
    },
  );

  bindDiscordLookup(
    "editSubFetchDiscordBtn",
    "edit-sub-discord-id",
    "editSubLookupStatus",
    "editSubDiscordPreview",
    {
      displayName: "edit-sub-display-name",
      username: "edit-sub-username",
      avatar: "edit-sub-avatar",
    },
  );

  // Live auto-calculated End Date from Start Date + Duration Days
  function bindAutoEndDate(startId, durationId, previewId) {
    const startEl = document.getElementById(startId);
    const durEl = document.getElementById(durationId);
    const previewEl = document.getElementById(previewId);
    if (!durEl || !previewEl) return;

    const update = () => {
      const startMs =
        startEl && startEl.value ? Date.parse(startEl.value) : Date.now();
      const days = Number(durEl.value || 30);
      if (!Number.isFinite(startMs) || !Number.isFinite(days)) return;
      const end = new Date(startMs + days * 24 * 60 * 60 * 1000);
      previewEl.textContent = end.toLocaleString();
    };

    startEl?.addEventListener("input", update);
    startEl?.addEventListener("change", update);
    durEl.addEventListener("change", update);
    update();
  }

  bindAutoEndDate("sub-started-at", "sub-duration", "subAutoEndPreview");
  bindAutoEndDate("edit-sub-started-at", "edit-sub-duration", "editSubAutoEndPreview");

  // Auto-sum selected service prices into Total Price on Add Subscriber form
  const addSubForm = document.getElementById("addSubscriberForm");
  const addTotalPrice = document.getElementById("sub-total-price");
  if (addSubForm && addTotalPrice) {
    const serviceBoxes = addSubForm.querySelectorAll('input[name="services"][data-price]');
    const syncServiceTotal = () => {
      let sum = 0;
      serviceBoxes.forEach((cb) => {
        if (cb.checked) sum += Number(cb.dataset.price || 0);
      });
      addTotalPrice.value = sum.toFixed(2);
      addTotalPrice.dispatchEvent(new Event("input"));
    };
    serviceBoxes.forEach((cb) => cb.addEventListener("change", syncServiceTotal));
  }

  // Clear inline validation error as soon as user checks a service or types a custom service
  document.querySelectorAll("#addSubscriberForm, #editSubscriberForm").forEach((form) => {
    const errBox = form.querySelector(".sub-service-error");
    const clearErr = () => {
      if (errBox) errBox.hidden = true;
    };
    form.querySelectorAll('input[name="services"]').forEach((cb) => {
      cb.addEventListener("change", clearErr);
    });
    form.querySelector('input[name="customServices"]')?.addEventListener("input", clearErr);
  });

  // Live debt calculator
  function bindDebtPreview(totalId, paidId, currencyId, boxId, valueId) {
    const totalEl = document.getElementById(totalId);
    const paidEl = document.getElementById(paidId);
    const curEl = document.getElementById(currencyId);
    const box = document.getElementById(boxId);
    const val = document.getElementById(valueId);
    if (!totalEl || !paidEl || !box || !val) return;

    const update = () => {
      const total = Math.max(0, Number(totalEl.value || 0));
      const paid = Math.max(0, Number(paidEl.value || 0));
      const debt = Math.max(0, total - paid);
      const currency = curEl?.value || "USD";
      box.classList.toggle("has-debt", debt > 0);
      val.textContent = `${debt.toFixed(2)} ${currency}`;
    };

    totalEl.addEventListener("input", update);
    paidEl.addEventListener("input", update);
    curEl?.addEventListener("change", update);
    update();
  }

  bindDebtPreview("sub-total-price", "sub-paid-amount", "sub-currency", "subDebtBox", "subDebtValue");
  bindDebtPreview("edit-sub-total-price", "edit-sub-paid-amount", "edit-sub-currency", "editSubDebtBox", "editSubDebtValue");

  // Admin Role Preset Auto-selection
  let rolePresets = {};
  try {
    rolePresets = JSON.parse(document.body.dataset.rolePresets || "{}");
  } catch {
    rolePresets = {};
  }

  function bindRolePresets(selectId, containerId) {
    const select = document.getElementById(selectId);
    const container = document.getElementById(containerId);
    if (!select || !container) return;

    const checkboxes = container.querySelectorAll('input[name="permissions"]');

    select.addEventListener("change", () => {
      const preset = rolePresets[select.value];
      if (!Array.isArray(preset)) return;
      checkboxes.forEach((cb) => {
        cb.checked = preset.includes(cb.value);
      });
    });

    checkboxes.forEach((cb) => {
      cb.addEventListener("change", () => {
        if (select.value !== "custom") {
          select.value = "custom";
        }
      });
    });
  }

  bindRolePresets("add-admin-role", "addAdminPerms");
  bindRolePresets("edit-admin-role", "editAdminPerms");

  // Helper to lock background scroll whenever any modal is open
  function syncBodyScroll() {
    const anyOpen = Boolean(document.querySelector(".modal-backdrop.open"));
    document.body.classList.toggle("modal-open", anyOpen);
  }

  function openModal(modal) {
    if (!modal) return;
    modal.classList.add("open");
    const body = modal.querySelector(".modal-body");
    if (body) body.scrollTop = 0;
    syncBodyScroll();
  }

  function closeModal(modal) {
    if (!modal) return;
    modal.classList.remove("open");
    syncBodyScroll();
  }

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
    closeModal(editModal);
    if (editFileInput) {
      editFileInput.value = "";
      renderUploadPreviews(editFileInput);
    }
  }

  document.querySelectorAll("[data-edit-product]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!editModal || !editForm) return;
      editForm.action = `/admin/products/${encodeURIComponent(btn.dataset.id || "")}/update`;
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

      openModal(editModal);
      editTitle?.focus();
    });
  });

  document.querySelectorAll("[data-close-edit]").forEach((btn) => {
    btn.addEventListener("click", closeEditModal);
  });
  editModal?.addEventListener("click", (e) => {
    if (e.target === editModal) closeEditModal();
  });

  // Edit Subscriber Modal
  const editSubModal = document.getElementById("editSubscriberModal");
  const editSubForm = document.getElementById("editSubscriberForm");

  function closeEditSubModal() {
    closeModal(editSubModal);
  }

  document.querySelectorAll("[data-edit-subscriber]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!editSubModal || !editSubForm) return;
      editSubForm.action = `/admin/subscribers/${encodeURIComponent(btn.dataset.id || "")}/update`;

      document.getElementById("edit-sub-discord-id").value = btn.dataset.discordId || "";
      document.getElementById("edit-sub-display-name").value = btn.dataset.displayName || "";
      document.getElementById("edit-sub-username").value = btn.dataset.username || "";
      document.getElementById("edit-sub-avatar").value = btn.dataset.avatar || "";
      document.getElementById("edit-sub-started-at").value = isoToLocalDatetimeInput(btn.dataset.startedAt || "");

      const durEl = document.getElementById("edit-sub-duration");
      if (durEl) {
        durEl.value = btn.dataset.durationKey && btn.dataset.durationKey !== "custom"
          ? btn.dataset.durationKey
          : "30";
        durEl.dispatchEvent(new Event("change"));
      }

      document.getElementById("edit-sub-custom-services").value = btn.dataset.customServices || "";
      document.getElementById("edit-sub-total-price").value = btn.dataset.totalPrice || "0";
      document.getElementById("edit-sub-paid-amount").value = btn.dataset.paidAmount || "0";
      document.getElementById("edit-sub-currency").value = btn.dataset.currency || "USD";
      document.getElementById("edit-sub-notes").value = btn.dataset.notes || "";
      document.getElementById("edit-sub-paused").checked = btn.dataset.paused === "true";

      let svcs = [];
      try {
        svcs = JSON.parse(btn.dataset.services || "[]");
      } catch {
        svcs = [];
      }
      editSubForm.querySelectorAll('input[name="services"]').forEach((cb) => {
        cb.checked = svcs.includes(cb.value);
      });

      const preview = document.getElementById("editSubDiscordPreview");
      if (preview && btn.dataset.avatar) {
        preview.hidden = false;
        preview.innerHTML = "";
        const img = document.createElement("img");
        img.src = btn.dataset.avatar;
        img.alt = btn.dataset.displayName || "";
        const info = document.createElement("div");
        const strong = document.createElement("strong");
        strong.textContent = btn.dataset.displayName || btn.dataset.discordId;
        const small = document.createElement("small");
        small.textContent = btn.dataset.username
          ? `@${btn.dataset.username} · ${btn.dataset.discordId}`
          : btn.dataset.discordId;
        info.appendChild(strong);
        info.appendChild(small);
        preview.appendChild(img);
        preview.appendChild(info);
      }

      document.getElementById("edit-sub-total-price").dispatchEvent(new Event("input"));
      openModal(editSubModal);
    });
  });

  document.querySelectorAll("[data-close-edit-sub]").forEach((btn) => {
    btn.addEventListener("click", closeEditSubModal);
  });
  editSubModal?.addEventListener("click", (e) => {
    if (e.target === editSubModal) closeEditSubModal();
  });

  // Edit Admin Modal
  const editAdminModal = document.getElementById("editAdminModal");
  const editAdminForm = document.getElementById("editAdminForm");
  const editAdminIdLabel = document.getElementById("editAdminIdLabel");
  const editAdminRole = document.getElementById("edit-admin-role");

  function closeEditAdminModal() {
    closeModal(editAdminModal);
  }

  document.querySelectorAll("[data-edit-admin]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!editAdminModal || !editAdminForm) return;
      const id = btn.dataset.id || "";
      editAdminForm.action = `/admin/admins/${encodeURIComponent(id)}/update`;
      if (editAdminIdLabel) editAdminIdLabel.textContent = id;
      if (editAdminRole) editAdminRole.value = btn.dataset.role || "custom";

      let perms = [];
      try {
        perms = JSON.parse(btn.dataset.permissions || "[]");
      } catch {
        perms = [];
      }
      editAdminForm.querySelectorAll('input[name="permissions"]').forEach((cb) => {
        cb.checked = perms.includes(cb.value);
      });

      openModal(editAdminModal);
    });
  });

  document.querySelectorAll("[data-close-edit-admin]").forEach((btn) => {
    btn.addEventListener("click", closeEditAdminModal);
  });
  editAdminModal?.addEventListener("click", (e) => {
    if (e.target === editAdminModal) closeEditAdminModal();
  });

  // Custom Confirmation Modal
  const confirmModal = document.getElementById("confirmModal");
  const confirmCard = document.getElementById("confirmModalCard");
  const confirmTitle = document.getElementById("confirmModalTitle");
  const confirmMessage = document.getElementById("confirmModalMessage");
  const confirmAccept = document.getElementById("confirmModalAccept");
  let pendingForm = null;

  function closeConfirmModal() {
    closeModal(confirmModal);
    pendingForm = null;
  }

  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (!form.hasAttribute("data-confirm")) return;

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

    if (form.id === "addSubscriberForm" || form.id === "editSubscriberForm") {
      const checked = form.querySelectorAll('input[name="services"]:checked').length;
      const customVal = (form.querySelector('input[name="customServices"]')?.value || "").trim();
      const errBox = form.querySelector(".sub-service-error");
      if (checked === 0 && !customVal) {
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
    if (!confirmModal || !confirmCard || !confirmAccept) return;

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

    openModal(confirmModal);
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

  // Renew Subscription Modal
  const renewModal = document.getElementById("renewSubscriberModal");
  const renewForm = document.getElementById("renewSubscriberForm");
  const renewNameLabel = document.getElementById("renewSubName");
  const renewCurEnd = document.getElementById("renewSubCurrentEnd");

  function closeRenewModal() {
    closeModal(renewModal);
  }

  document.querySelectorAll("[data-renew-subscriber]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!renewModal || !renewForm) return;
      renewForm.action = `/admin/subscribers/${encodeURIComponent(btn.dataset.id || "")}/renew`;
      if (renewNameLabel) renewNameLabel.textContent = btn.dataset.displayName || "";
      if (renewCurEnd) {
        const dt = btn.dataset.expiresAt ? new Date(btn.dataset.expiresAt).toLocaleString() : "—";
        renewCurEnd.textContent = dt;
      }
      openModal(renewModal);
    });
  });

  document.querySelectorAll("[data-close-renew]").forEach((btn) => {
    btn.addEventListener("click", closeRenewModal);
  });
  renewModal?.addEventListener("click", (e) => {
    if (e.target === renewModal) closeRenewModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (confirmModal?.classList.contains("open")) closeConfirmModal();
      else if (editModal?.classList.contains("open")) closeEditModal();
      else if (editSubModal?.classList.contains("open")) closeEditSubModal();
      else if (renewModal?.classList.contains("open")) closeRenewModal();
      else if (editAdminModal?.classList.contains("open")) closeEditAdminModal();
      else closeSidebar();
    }
  });
});
