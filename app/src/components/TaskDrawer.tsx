import { t } from "../lib/i18n";
import { useState } from "react";
import type { TaskPlan } from "../types";
import { Icon } from "./Icon";

export function TaskDrawer({
  plan,
  onRun,
  onCancel
}: {
  plan: TaskPlan;
  onRun: (command: string) => void;
  onCancel: () => void;
}) {
  const [reviewing, setReviewing] = useState(false);
  const [command, setCommand] = useState(plan.command);
  return (
    <aside className="task-drawer">
      <div className="task-title">
        <div>
          <span className="task-icon"><Icon name="spark" /></span>
          <div><strong>{t("Command review")}</strong><small>{t("Manual approval")}</small></div>
        </div>
        <button className="icon-button" onClick={onCancel} aria-label={t("Close task")}><Icon name="close" /></button>
      </div>
      <div className="request-card">
        <span>{t("You asked")}</span>
        <p data-i18n-content={plan.localized ? undefined : "user"}>{plan.localized ? t(plan.request) : plan.request}</p>
      </div>
      <div className="plan-list">
        <span>{t("Proposed plan")}</span>
        {plan.steps.map((step) => <div key={step}><i>✓</i>{plan.localized ? t(step) : step}</div>)}
      </div>
      <label className="command-preview">
        <span>{t("Proposed command")}</span>
        {reviewing ? (
          <textarea value={command} onChange={(event) => setCommand(event.target.value)} />
        ) : (
          <code>{command}</code>
        )}
      </label>
      <div className={`risk-note ${plan.risk}`}>
        <Icon name="shield" />
        <span>{plan.localized ? t(plan.note) : plan.note}</span>
      </div>
      <div className="task-actions">
        <button className="primary" onClick={() => onRun(command)}>{t("Run")}</button>
        <button onClick={() => setReviewing((value) => !value)}>{reviewing ? t("Done") : t("Review")}</button>
        <button onClick={onCancel}>{t("Cancel")}</button>
      </div>
    </aside>
  );
}
