const viewTitles = {
  workbench: "今日工作台",
  products: "产品中心",
  launches: "发布任务",
  automation: "自动化",
  efficiency: "效能与成本",
  intelligence: "市场情报",
};

const toast = document.querySelector("#toast");
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function setView(viewName, updateHash = true) {
  const safeView = viewTitles[viewName] ? viewName : "workbench";

  document.querySelectorAll(".view").forEach((view) => {
    view.classList.toggle("active", view.id === `${safeView}-view`);
  });

  document.querySelectorAll(".nav-item").forEach((item) => {
    const active = item.dataset.view === safeView;
    item.classList.toggle("active", active);
    if (active) {
      item.setAttribute("aria-current", "page");
    } else {
      item.removeAttribute("aria-current");
    }
  });

  document.querySelector("#page-title").textContent = viewTitles[safeView];
  document.title = `${viewTitles[safeView]} · SailForge V2`;

  if (updateHash) {
    history.replaceState(null, "", `#${safeView}`);
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-view]").forEach((button) => {
  button.addEventListener("click", () => setView(button.dataset.view));
});

document.querySelectorAll("[data-view-jump]").forEach((button) => {
  button.addEventListener("click", () => setView(button.dataset.viewJump));
});

document.querySelector(".brand").addEventListener("click", (event) => {
  event.preventDefault();
  setView("workbench");
});

document.querySelector("#connect-store").addEventListener("click", () => {
  showToast("原型演示：将打开 Shopify 授权流程，不会读取受限账户数据。");
});

document.querySelectorAll(".optimization-box button").forEach((button) => {
  button.addEventListener("click", () => showToast("建议已加入商品优化草稿，等待产品负责人确认。"));
});

const musicConfirm = document.querySelector("#music-confirm");
const musicCheckbox = document.querySelectorAll(".check-row input")[2];
const approveButton = document.querySelector("#approve-launch");

musicConfirm.addEventListener("click", () => {
  musicCheckbox.checked = true;
  approveButton.disabled = false;
  musicConfirm.textContent = "音乐授权已确认";
  musicConfirm.classList.remove("primary-button");
  musicConfirm.classList.add("secondary-button");
  showToast("已记录授权确认，发布任务现在可以提交。");
});

musicCheckbox.addEventListener("change", () => {
  approveButton.disabled = !musicCheckbox.checked;
});

approveButton.addEventListener("click", () => {
  showToast("发布计划已确认：将创建 3 个平台草稿，并在失败时请求人工处理。");
});

document.querySelectorAll(".lead-table .primary-button").forEach((button) => {
  button.addEventListener("click", () => {
    button.textContent = "已交给销售";
    button.classList.remove("primary-button");
    button.classList.add("secondary-button");
    showToast("线索已确认，仅向授权的销售负责人共享。");
  });
});

window.addEventListener("hashchange", () => setView(location.hash.slice(1), false));
setView(location.hash.slice(1), false);
