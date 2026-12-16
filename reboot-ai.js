import {answerRebootQuestion} from "./reboot-ai-core.mjs?v=20261216-monthly-scenarios";

/**
 * Guided Reboot AI preview.
 * The browser never sends question text or fictional finance documents to an AI provider.
 * Chat history is intentionally in memory only; never mix it into a cloud workspace.
 */
(() => {
  "use strict";
  const plus = document.getElementById("pro-command-center");
  const layout = plus?.querySelector(".pro-layout");
  if (!layout || !window.moneyRebootApp?.snapshot || document.getElementById("mr-reboot-ai")) return;

  const panel = document.createElement("section");
  panel.className = "pro-panel pro-wide mr-ai-panel";
  panel.id = "mr-reboot-ai";
  panel.setAttribute("aria-labelledby", "mr-ai-title");
  panel.innerHTML =
    '<div class="pro-panel-head"><div><div class="pro-eyebrow">05 / YOUR PLANNING COMPANION</div>' +
    '<h3 id="mr-ai-title">✦ Reboot AI</h3><p>Ask questions about your fictional entries and get clear, calculation-based answers.</p></div>' +
    '<span class="pro-tag">Guided preview</span></div>' +
    '<div class="mr-ai-alert" id="mr-ai-alert" hidden role="status"></div>' +
    '<div class="mr-ai-chat" id="mr-ai-messages" role="log" aria-label="Reboot AI conversation" aria-live="polite" aria-relevant="additions text"></div>' +
    '<div class="mr-ai-suggestions" role="group" aria-label="Try a question">' +
      '<button type="button" data-ai-prompt="Where am I spending the most?">Biggest expenses</button>' +
      '<button type="button" data-ai-prompt="How much could I save?">Money left over</button>' +
      '<button type="button" data-ai-prompt="How much are my subscriptions?">Subscriptions</button>' +
      '<button type="button" data-ai-prompt="What if I earn $500 more each month?">+$500/month scenario</button>' +
      '<button type="button" data-ai-prompt="How can I pay off debt?">Debt overview</button>' +
      '<button type="button" data-ai-prompt="How are my savings goals?">Savings goals</button>' +
    '</div>' +
    '<form id="mr-ai-form" class="mr-ai-form">' +
      '<label for="mr-ai-question">Ask about your sample money</label>' +
      '<div class="mr-ai-entry"><input id="mr-ai-question" type="text" autocomplete="off" maxlength="320" placeholder="Try: Earn $500 more per month?" required>' +
      '<button class="primary" type="submit">Ask</button></div>' +
    '</form>' +
    '<div class="mr-ai-controls"><button type="button" id="mr-ai-clear">Clear conversation</button>' +
    '<span>Uses the selected month and current fictional entries.</span></div>' +
    '<p class="pro-disclaimer">This is a guided calculation preview, not a generative AI model. No question or financial record is sent to an AI service. Answers use hypothetical entries and may miss expenses or other context. No bank connections, payments, or financial advice.</p>';
  layout.prepend(panel);

  const log = panel.querySelector("#mr-ai-messages");
  const form = panel.querySelector("#mr-ai-form");
  const input = panel.querySelector("#mr-ai-question");
  const alert = panel.querySelector("#mr-ai-alert");
  const clear = panel.querySelector("#mr-ai-clear");
  const examples = panel.querySelectorAll("[data-ai-prompt]");
  let interactions = 0;

  function cloudActive() {
    try { return window.moneyRebootCloud?.isActive?.() === true; }
    catch (_) { return true; }
  }
  function append(role, message) {
    const bubble = document.createElement("div");
    bubble.className = "mr-ai-message mr-ai-" + role;
    const speaker = document.createElement("strong");
    speaker.textContent = role === "assistant" ? "Reboot AI preview" : "You";
    const text = document.createElement("p");
    text.textContent = message;
    bubble.append(speaker, text);
    log.appendChild(bubble);
    while (log.children.length > 18) log.firstElementChild?.remove();
    log.scrollTop = log.scrollHeight;
  }
  function clearConversation() {
    log.replaceChildren();
    interactions = 0;
    input.value = "";
    append("assistant", "Ask about your sample finances, or choose a question below. I will show the calculation using the selected month.");
  }
  function syncWorkspace() {
    const disabled = cloudActive();
    if (disabled && interactions > 0) clearConversation();
    alert.hidden = !disabled;
    if (disabled) alert.textContent = "Reboot AI is limited to Local Demo for this preview. Switch back to Local Demo before asking questions; signed-in cloud drafts are intentionally excluded.";
    input.disabled = disabled;
    form.querySelector('button[type="submit"]').disabled = disabled;
    examples.forEach(button => { button.disabled = disabled; });
    return !disabled;
  }
  function ask(question) {
    if (!syncWorkspace()) return;
    const message = String(question || "").trim().slice(0,320);
    if (!message) return;
    append("user", message);
    let reply;
    try {
      const doc = window.moneyRebootApp.snapshot();
      const month = document.getElementById("month")?.value || "";
      reply = answerRebootQuestion(message, doc, month);
    } catch (_) {
      reply = "I couldn't calculate that from your current demo entries. Check the sample data and try again.";
    }
    append("assistant", reply);
    interactions++;
  }
  form.addEventListener("submit", event => {
    event.preventDefault();
    const question = input.value;
    if (!question.trim()) return;
    ask(question);
    input.value = "";
    input.focus();
  });
  examples.forEach(button => button.addEventListener("click", () => {
    ask(button.dataset.aiPrompt);
    if (!input.disabled) input.focus();
  }));
  clear.addEventListener("click", clearConversation);

  // Drop prior answers when documents change identity or a different draft is loaded.
  // Reading the newest snapshot on each question also avoids stale results.
  const originalReplace = window.moneyRebootApp.replaceDocument;
  if (typeof originalReplace === "function") {
    window.moneyRebootApp.replaceDocument = function(...args) {
      clearConversation();
      return originalReplace.apply(this, args);
    };
  }
  document.addEventListener("click", event => {
    if (event.target.closest(".pro-nav-button, #mr-pro-sidebar-card, .mr-ai-panel")) syncWorkspace();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) syncWorkspace(); });
  clearConversation();
  syncWorkspace();
})();
