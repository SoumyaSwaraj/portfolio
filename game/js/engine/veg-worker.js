// Runs planting and growing jobs away from the main thread.
import { run, setKeepOut } from "./veg-scatter.js";
import { growTree, growProp } from "./veg-grow.js";

self.onmessage = ({ data: job }) => {
  if (job.type === "keepOut") { setKeepOut(job.list); return; }
  const out = job.type === "grow" ? (job.prop ? growProp(job.prop, job.lod) : growTree(job.tree, job.lod)) : run(job);
  self.postMessage({ id: job.id, out }, Object.values(out).filter(v => v?.buffer).map(v => v.buffer));
};
