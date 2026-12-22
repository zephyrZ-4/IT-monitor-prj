import type { PreviewGroup } from "@/features/converters/procedure/types";

const columns = [
  "验证规程ID",
  "覆盖需求",
  "用例标识",
  "验证用例",
  "配置文件",
  "验证目标",
  "验证说明",
  "验证步骤",
  "合格判据",
];

function MultilineCell({ value }: { value: string }) {
  return <span className="multiline">{value || "—"}</span>;
}

export function PreviewTable({ groups }: { groups: PreviewGroup[] }) {
  return (
    <div className="preview-scroll">
      <table className="preview-table">
        <thead>
          <tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr>
        </thead>
        <tbody>
          {groups.flatMap((group) => {
            const rowSpan = Math.max(group.rows.length, 1);
            const rows = group.rows.length ? group.rows : [{ stepKey: "", step: "", criterion: "" }];
            return rows.map((row, index) => (
              <tr key={`${group.procedureId}-${row.stepKey || index}`}>
                {index === 0 && (
                  <>
                    <td rowSpan={rowSpan}><MultilineCell value={group.procedureId} /></td>
                    <td rowSpan={rowSpan}><MultilineCell value={group.requirements} /></td>
                    <td rowSpan={rowSpan}><MultilineCell value={group.caseIds} /></td>
                    <td rowSpan={rowSpan}><MultilineCell value={group.testCases} /></td>
                    <td rowSpan={rowSpan}><MultilineCell value={group.configFiles} /></td>
                    <td rowSpan={rowSpan} className="wide-cell"><MultilineCell value={group.objective} /></td>
                    <td rowSpan={rowSpan} className="wide-cell"><MultilineCell value={group.description} /></td>
                  </>
                )}
                <td className="step-cell"><MultilineCell value={row.step} /></td>
                <td className="criterion-cell"><MultilineCell value={row.criterion} /></td>
              </tr>
            ));
          })}
        </tbody>
      </table>
    </div>
  );
}
