import { QUANTITY_FIELDS } from "../quantityProgress.ts";

/** undefined が JSON で消える省略可能なタスク項目。削除は null で運ぶ。 */
export const OPTIONAL_TASK_FIELDS = ["isUnestimated", ...QUANTITY_FIELDS] as const;
