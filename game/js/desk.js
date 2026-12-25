import { PERSON } from "./content.js";
import {
  HISTORY, chooseNight, loadNight, nightStep, resultCopy, startNight,
} from "./night.js";
import {
  STAMPS, clearPoster, importPosterFile, loadPassport,
} from "./keepsakes.js";

export function mountDesk(root, hooks = {}) {
  let night = null;

  function close() {
    root.classList.add("hidden");
    root.innerHTML = "";
    night = null;
    hooks.onClose?.();
  }

  function shell(kicker, title, body) {
    root.innerHTML = `
      <article class="desk-card">
        <p class="kicker">${kicker}</p>
        <h2>${title}</h2>
        ${body}
        <div class="dialog-actions">
          <button class="btn" id="desk-close" type="button">Back to town</button>
        </div>
      </article>
    `;
    root.classList.remove("hidden");
    root.querySelector("#desk-close").addEventListener("click", close);
  }

  function renderNight() {
    const step = nightStep(night);
    const saved = loadNight();
    const last = saved.runs[0];
    if (night.over) {
      const copy = resultCopy(night);
      shell("Replay · not the record", "The Night the Server Fell", `
        <p class="history-label">History</p>
        <p>${copy.history}</p>
        <p class="history-label">${night.over === "held" ? "Alternate result" : "Replay result"}</p>
        <p>${copy.replay}</p>
        <ol class="night-log">${night.choices.map((item) => `<li><strong>${item.step}.</strong> ${item.choice} ${item.note}</li>`).join("")}</ol>
        <div class="dialog-actions">
          <button class="btn btn-gold" id="night-again" type="button">Play the night again</button>
        </div>
      `);
      root.querySelector("#night-again").addEventListener("click", () => {
        night = startNight();
        renderNight();
      });
      return;
    }
    shell("Replayable mission", "The Night the Server Fell", `
      <p>${HISTORY}</p>
      <p>This night is a replay. Decisions here can keep a server online. A kept-online ending is an alternate result, not history.</p>
      <p class="night-meters">Members ${night.members.toLocaleString("en-IN")} · Capacity ${night.capacity} · Stability ${night.stability}</p>
      <h3>${step.title}</h3>
      <p>${step.text}</p>
      <div class="night-choices">
        ${step.choices.map((choice) => `<button class="btn" type="button" data-choice="${choice.id}">${choice.label}</button>`).join("")}
      </div>
      ${last ? `<p class="night-last">Last replay: ${last.alternate ? "alternate result, stayed online" : "fell"}.</p>` : ""}
    `);
    root.querySelectorAll("[data-choice]").forEach((btn) => {
      btn.addEventListener("click", () => {
        chooseNight(night, btn.dataset.choice);
        renderNight();
      });
    });
  }

  function openNight() {
    night = startNight();
    renderNight();
  }

  async function openPoster(record) {
    shell("JustEdit Studio", "Town poster", `
      <p>JustEdit keeps the design on your device. This town cannot receive the file from justedit.io, so make the poster there, export a PNG, JPG, or WebP, and import it here.</p>
      <p>Images stay on this device. The limit is 2 MB and 2048 pixels on a side.</p>
      <div class="dialog-actions">
        <a class="btn btn-gold" id="poster-open" href="https://justedit.io/studio/" target="_blank" rel="noopener">Open JustEdit</a>
      </div>
      <label class="poster-pick">Import the exported image
        <input id="poster-file" type="file" accept="image/png,image/jpeg,image/webp" />
      </label>
      <p id="poster-status">${record ? `Hanging ${record.name} on the town billboards.` : "No player poster is hanging yet."}</p>
      <img id="poster-preview" class="poster-preview ${record ? "" : "hidden"}" alt="Imported town poster" src="${record?.dataUrl || ""}" />
      <div class="dialog-actions">
        <button class="btn" id="poster-clear" type="button">Take the poster down</button>
      </div>
    `);
    root.querySelector("#poster-file").addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      const result = await importPosterFile(file);
      const status = root.querySelector("#poster-status");
      if (!result.ok) {
        status.textContent = result.error;
        return;
      }
      status.textContent = `Hanging ${result.record.name} on the town billboards.`;
      const preview = root.querySelector("#poster-preview");
      preview.src = result.record.dataUrl;
      preview.classList.remove("hidden");
      hooks.onPoster?.(result.record);
    });
    root.querySelector("#poster-clear").addEventListener("click", async () => {
      await clearPoster();
      hooks.onPoster?.(null);
      root.querySelector("#poster-status").textContent = "The town billboards are back to their own posters.";
      root.querySelector("#poster-preview").classList.add("hidden");
    });
  }

  function openPassport() {
    const passport = loadPassport();
    const earned = STAMPS.filter((stamp) => passport.stamps[stamp.id]).length;
    shell("withicons · MIT icons", "Town passport", `
      <p>Beat a resident at their own table to earn a stamp. Each stamp uses a withicons line icon. The icons are MIT licensed. Credit is not required. The license text stays with the icon files.</p>
      <p>${earned} of ${STAMPS.length} stamps.</p>
      <div class="passport-grid">
        ${STAMPS.map((stamp) => {
          const got = passport.stamps[stamp.id];
          return `<div class="passport-stamp ${got ? "earned" : ""}">
            <img alt="" src="assets/icons/withicons/${stamp.icon}.svg" />
            <strong>${stamp.name}</strong>
            <span>${got ? stamp.label : "Not earned yet"}</span>
          </div>`;
        }).join("")}
      </div>
      <p><a href="${PERSON.withicons}" target="_blank" rel="noopener">withicons.com</a> · <a href="assets/icons/withicons/LICENSE.txt" target="_blank" rel="noopener">Icon license</a></p>
      <img class="passport-mark" alt="" src="assets/icons/withicons/stamp.svg" />
    `);
  }

  return {
    openNight,
    openPoster,
    openPassport,
    close,
    isOpen() { return !root.classList.contains("hidden"); },
    state() {
      return {
        open: !root.classList.contains("hidden"),
        night: night ? { step: night.step, over: night.over, members: night.members, capacity: night.capacity, stability: night.stability } : null,
      };
    },
  };
}
