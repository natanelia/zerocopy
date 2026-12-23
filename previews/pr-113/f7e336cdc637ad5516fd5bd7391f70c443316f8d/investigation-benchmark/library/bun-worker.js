import "./bun-shared.js";
import * as api from "./worker.js";
export * from "./worker.js";
for (const key of ["connect","connectSharedSession","createSharedSession","createSharedState","defineTasks","local","pool","receiveShared","serve","shareWithWorker","spawn"]) {
  if (api[key].name !== key) Object.defineProperty(api[key], 'name', { value: key });
}