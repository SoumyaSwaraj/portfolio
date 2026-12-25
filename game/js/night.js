const STORE = "swaraj-night-v1";

export const HISTORY = "In the recorded history, the clan network reached 15,000 members, then collapsed on shared hosting.";

const STEPS = [
  {
    title: "The first rush",
    members: 2200,
    text: "People arrive faster than the first pages were built for. The site is still on one shared host.",
    choices: [
      { id: "share", label: "Keep every request on the shared host", capacity: -1, stability: -1, note: "The same box now carries the rush." },
      { id: "split", label: "Move live sessions off the main box", capacity: 2, stability: 1, note: "Logins stop fighting the rest of the site." },
    ],
  },
  {
    title: "Evening peak",
    members: 6100,
    text: "Clan halls fill at the same hour. Writes stack up behind reads.",
    choices: [
      { id: "sync", label: "Write every action straight to disk", capacity: -1, stability: -1, note: "Each click waits on the same disk." },
      { id: "queue", label: "Queue the writes and serve the halls first", capacity: 1, stability: 2, note: "The peak can wait a moment without dropping the halls." },
    ],
  },
  {
    title: "The disk fills",
    members: 9800,
    text: "Logs and old threads sit on the same disk as the live site.",
    choices: [
      { id: "keep", label: "Keep every log on the live disk", capacity: -1, stability: -2, note: "The live site and the archive share one filling disk." },
      { id: "archive", label: "Move old logs off the live disk", capacity: 2, stability: 1, note: "The live site keeps room to breathe." },
    ],
  },
  {
    title: "The host warns",
    members: 12800,
    text: "The shared host is at its limit. A larger plan is still the same kind of box.",
    choices: [
      { id: "squeeze", label: "Squeeze more from the same shared plan", capacity: 0, stability: -2, note: "The warning stays. The box does not change." },
      { id: "leave", label: "Move the live site off shared hosting", capacity: 3, stability: 2, note: "The replay leaves the limit that history records." },
    ],
  },
  {
    title: "Fifteen thousand",
    members: 15000,
    text: "The member count reaches the number history records. The night decides whether this replay stays up.",
    choices: [
      { id: "open", label: "Leave signups open with no spare capacity", capacity: -2, stability: -2, note: "The last arrivals land on whatever is left." },
      { id: "spare", label: "Hold a spare and watch the error rate", capacity: 1, stability: 2, note: "The replay keeps a margin through the last rush." },
    ],
  },
];

export function loadNight() {
  try {
    return JSON.parse(localStorage.getItem(STORE) || "null") || { runs: [] };
  } catch {
    return { runs: [] };
  }
}

function saveNight(data) {
  try {
    localStorage.setItem(STORE, JSON.stringify(data));
  } catch {
    /* private mode */
  }
}

export function startNight() {
  return { step: 0, capacity: 3, stability: 3, members: 400, choices: [], over: null };
}

export function chooseNight(run, choiceId) {
  if (run.over) return run;
  const step = STEPS[run.step];
  const choice = step.choices.find((item) => item.id === choiceId);
  if (!choice) return run;
  run.capacity += choice.capacity;
  run.stability += choice.stability;
  run.members = step.members;
  run.choices.push({ step: step.title, choice: choice.label, note: choice.note });
  const need = 2 + run.step;
  if (run.stability <= 0 || run.capacity < need) {
    run.over = "fell";
    finishNight(run);
    return run;
  }
  run.step += 1;
  if (run.step >= STEPS.length) {
    run.over = run.capacity >= 6 && run.stability >= 2 ? "held" : "fell";
    finishNight(run);
  }
  return run;
}

function finishNight(run) {
  const data = loadNight();
  data.runs.unshift({
    at: Date.now(),
    result: run.over,
    alternate: run.over === "held",
    members: run.members,
    choices: run.choices.slice(),
  });
  data.runs = data.runs.slice(0, 8);
  saveNight(data);
}

export function nightStep(run) {
  return STEPS[run.step] || null;
}

export function resultCopy(run) {
  const history = HISTORY;
  if (run.over === "held") {
    return {
      history,
      replay: "Alternate result: in this replay the server stayed online through 15,000 members. That is not what happened.",
    };
  }
  return {
    history,
    replay: "Replay result: the server fell. This run ends the way the recorded night did, and it is still a replay.",
  };
}
