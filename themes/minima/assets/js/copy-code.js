// Adds a copy button to each code block in post content. The button only
// appears where the Clipboard API is available (secure contexts), so pages
// without JavaScript or clipboard access show plain code blocks.

const SVG_ATTRS =
  'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';

const COPY_ICON = `<svg class="icon-copy" ${SVG_ATTRS}><path d="M16.5 8.25V6a2.25 2.25 0 0 0-2.25-2.25H6A2.25 2.25 0 0 0 3.75 6v8.25A2.25 2.25 0 0 0 6 16.5h2.25m8.25-8.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-7.5A2.25 2.25 0 0 1 8.25 18v-1.5m8.25-8.25h-6a2.25 2.25 0 0 0-2.25 2.25v6" /></svg>`;

const COPIED_ICON = `<svg class="icon-copied" ${SVG_ATTRS}><path d="m4.5 12.75 6 6 9-13.5" /></svg>`;

const LABEL = "Copy code";
const COPIED_LABEL = "Copied";
const RESET_MS = 2000;

function addButton(pre) {
  const wrapper = document.createElement("div");
  wrapper.className = "code-block";
  pre.replaceWith(wrapper);
  wrapper.append(pre);

  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy-code";
  button.title = LABEL;
  button.setAttribute("aria-label", LABEL);
  button.innerHTML = COPY_ICON + COPIED_ICON;
  wrapper.append(button);

  let timer;
  button.addEventListener("click", async () => {
    // Every line of the block, without the trailing newline that would run a
    // pasted command right away.
    const text = (pre.querySelector("code") ?? pre).textContent.replace(
      /\n+$/,
      "",
    );
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    button.classList.add("copied");
    button.title = COPIED_LABEL;
    button.setAttribute("aria-label", COPIED_LABEL);
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.classList.remove("copied");
      button.title = LABEL;
      button.setAttribute("aria-label", LABEL);
    }, RESET_MS);
  });
}

function init() {
  if (!navigator.clipboard?.writeText) return;
  document.querySelectorAll(".post-content pre").forEach(addButton);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
