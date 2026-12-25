import assert from "node:assert/strict";
import test from "node:test";
import { isCategoryId, isConfigurableTicketType, isTemplateId, ticketTypeLabel } from "../lib/ticket-types";
import { emptyTemplateDraft, formValuesSummary, validateFormValues, validateTemplateDraft } from "../lib/ticket-template";
import { ticketListFilter } from "../lib/ticket-list";

test("动态工单标识、分类标识和配置类型可以区分内置工单", () => {
  assert.equal(isTemplateId("tpl_ab12cd34ef56"), true);
  assert.equal(isTemplateId("cluster-adjustment"), false);
  assert.equal(isCategoryId("svn"), false);
  assert.equal(isCategoryId("cat_ab12cd34ef56"), true);
  assert.equal(isConfigurableTicketType("cluster-adjustment"), true);
  assert.equal(isConfigurableTicketType("cluster-resource"), false);
  assert.equal(isConfigurableTicketType("tpl_ab12cd34ef56"), true);
  assert.equal(ticketTypeLabel("tpl_ab12cd34ef56", { "tpl_ab12cd34ef56": "SVN · 权限申请" }), "SVN · 权限申请");
});

test("模板草稿校验字段、下拉选项和审批设置", () => {
  const draft = emptyTemplateDraft();
  assert.equal(validateTemplateDraft(draft).fields[0].type, "textarea");
  assert.throws(() => validateTemplateDraft({ ...draft, fields: [] }), /1-30/);
  assert.throws(() => validateTemplateDraft({
    ...draft,
    fields: [{ id: "fld_abcd1234", type: "select", label: "类型", required: true, options: [], optionSource: "manual" }],
  }), /下拉/);
  const ready = validateTemplateDraft({
    ...draft,
    fields: [
      { id: "fld_abcd1234", type: "text", label: "标题", required: true, options: [], optionSource: "manual" },
      { id: "fld_abcd1235", type: "select", label: "项目", required: true, options: ["A", "B"], optionSource: "manual" },
    ],
    approval: { mode: "offline", offlineNames: ["张三"], approverIds: [] },
  });
  const values = validateFormValues(ready, { fld_abcd1234: " 申请 ", fld_abcd1235: "A" }, { manual: [], "cluster-projects": [], "polarion-projects": [], "polarion-categories": [] });
  assert.deepEqual(values, { fld_abcd1234: "申请", fld_abcd1235: "A" });
  assert.match(formValuesSummary(ready, values), /标题：申请/);
  assert.throws(() => validateFormValues(ready, { fld_abcd1234: "申请", fld_abcd1235: "C" }, { manual: [], "cluster-projects": [], "polarion-projects": [], "polarion-categories": [] }), /项目/);
});

test("工单列表筛选接受动态模板类型", () => {
  assert.deepEqual(ticketListFilter({ type: "tpl_ab12cd34ef56", status: "待处理" }), { category: "", type: "tpl_ab12cd34ef56", status: "待处理" });
  assert.equal(ticketListFilter({ type: "not-a-type" }).type, "");
});
