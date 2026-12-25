import assert from "node:assert/strict";
import test from "node:test";
import { activityFilters, activityLabel, activityRows, sortActivity, type ActivityBatch, type ActivitySnapshot } from "../lib/activity";
import { ACTIVITY_BATCH_LIST_SQL } from "../lib/data";

const gb = 1024 ** 3;
const batches = [1, 2, 3, 4].map(id => ({ id: String(id), imported_at: new Date(2026, 10, id), user_count: 4 } satisfies ActivityBatch));
function snapshots(account: string, values: (number | null | "absent")[]): ActivitySnapshot[] {
  return values.flatMap((value, index) => value === "absent" ? [] : [{
    batch_id: batches[index].id, account, name: account, department: "", status: "正常", actual_user: account,
    used_bytes: value === null ? null : String(value * gb),
  }]);
}

test("a zero net change does not hide intermediate movement or qualify as idle", () => {
  const [swing, steady] = activityRows(batches, [
    ...snapshots("swing", [100, 130, 100, 100]), ...snapshots("steady", [100, 100, 100, 100]),
  ], gb, 3);
  assert.equal(swing.net, 0);
  assert.equal(swing.movement, 60 * gb);
  assert.equal(swing.streak, 1);
  assert.equal(swing.candidate, false);
  assert.equal(steady.movement, 0);
  assert.equal(steady.streak, 3);
  assert.equal(steady.candidate, true);
  assert.deepEqual(sortActivity([swing, steady], "movement", true).map(row => row.account), ["steady", "swing"]);
});

test("a missing measurement or absent account breaks comparisons; zero remains a measurement", () => {
  const [missing, absent, zero] = activityRows(batches, [
    ...snapshots("missing", [100, null, 100, 100]), ...snapshots("absent", [100, 100, 100, "absent"]),
    ...snapshots("zero", [0, 0, 0, 0]),
  ], gb, 1);
  assert.equal(missing.net, 0);
  assert.equal(missing.comparable, 1);
  assert.equal(missing.points[1].state, "missing");
  assert.equal(missing.points[2].delta, null);
  assert.equal(missing.candidate, false);
  assert.equal(absent.net, null);
  assert.equal(absent.presentAtEnd, false);
  assert.equal(absent.points[3].state, "absent");
  assert.equal(absent.streak, 0);
  assert.equal(zero.observed, 4);
  assert.equal(zero.candidate, true);
});

test("activity batch list orders by the numeric import id", () => {
  assert.match(ACTIVITY_BATCH_LIST_SQL, /FROM import_batches b/);
  assert.match(ACTIVITY_BATCH_LIST_SQL, /ORDER BY b\.id DESC/);
  assert.doesNotMatch(ACTIVITY_BATCH_LIST_SQL, /ORDER BY id DESC/);
});

test("two-digit batch ranges keep every imported batch in numeric order", () => {
  const many = Array.from({ length: 17 }, (_, index) => ({
    id: String(17 - index), imported_at: new Date(2026, 11, 17 - index), user_count: 4,
  } satisfies ActivityBatch));
  assert.deepEqual(activityFilters({}, many).selected.map(batch => batch.id), ["14", "15", "16", "17"]);
  assert.deepEqual(activityFilters({ start: "9", end: "10" }, many).selected.map(batch => batch.id), ["9", "10"]);
  assert.deepEqual(activityFilters({ start: "10", end: "9" }, many).selected.map(batch => batch.id), ["9", "10"]);
  assert.deepEqual(activityFilters({ start: "1", end: "17" }, many).selected.map(batch => batch.id), Array.from({ length: 17 }, (_, index) => String(index + 1)));
  assert.deepEqual(activityFilters({ start: "8", end: "10" }, many).selected.map(batch => batch.id), ["8", "9", "10"]);
  assert.deepEqual(activityFilters({ start: "8", end: "12" }, many).selected.map(batch => batch.id), ["8", "9", "10", "11", "12"]);
  assert.deepEqual(activityFilters({ start: "8", end: "17" }, many).selected.map(batch => batch.id), ["8", "9", "10", "11", "12", "13", "14", "15", "16", "17"]);
  const gapped = ["12", "10", "8"].map(id => ({ id, imported_at: new Date(2026, 11, Number(id)), user_count: 2 } satisfies ActivityBatch));
  assert.deepEqual(activityFilters({ start: "8", end: "12" }, gapped).selected.map(batch => batch.id), ["8", "10", "12"]);
});

test("usage change labels describe consecutive low movement without a review workflow", () => {
  const [steady] = activityRows(batches, snapshots("steady", [100, 100, 100, 100]), gb, 3);
  assert.equal(activityLabel(steady), "连续低变化");
  const [changed] = activityRows(batches, snapshots("changed", [100, 130, 100, 100]), gb, 3);
  assert.equal(activityLabel(changed), "未满足连续低变化条件");
});

test("range selection includes intermediate imports and allows a zero threshold", () => {
  const filters = activityFilters({ start: "2", end: "4", gb: "0", volume: "home" }, [...batches].reverse());
  assert.deepEqual(filters.selected.map(batch => batch.id), ["2", "3", "4"]);
  assert.equal(filters.gb, 0);
  assert.equal(filters.volume, "home");
  const reversed = activityFilters({ start: "4", end: "2" }, [...batches].reverse());
  assert.deepEqual(reversed.selected.map(batch => batch.id), ["2", "3", "4"]);
  const [single] = activityRows([batches[0]], snapshots("one", [0]), 0, 1);
  assert.equal(single.net, null);
  assert.equal(single.movement, null);
  assert.equal(single.candidate, false);
});

test("missing usage across two-digit batches stays incomplete and does not invent comparisons", () => {
  const range = [8, 9, 10, 11, 12].map(id => ({ id: String(id), imported_at: new Date(2026, 11, id), user_count: 2 } satisfies ActivityBatch));
  const series = (account: string, values: (number | null)[]) => values.flatMap((value, index) => value === null ? [] : [{
    batch_id: range[index].id, account, name: account, department: "", status: "正常", actual_user: account,
    used_bytes: String(value * gb),
  }]);
  const [complete, partial] = activityRows(range, [
    ...series("A", [100, 108, 107, 108, 108.5]),
    ...series("B", [100, 108, null, 108, 108.5]),
  ], gb, 3);
  assert.equal(complete.net, 8.5 * gb);
  assert.equal(complete.movement, 10.5 * gb);
  assert.equal(complete.observed, 5);
  assert.equal(complete.comparable, 4);
  assert.equal(complete.streak, 3);
  assert.equal(complete.candidate, true);
  assert.equal(activityLabel(complete), "连续低变化");
  assert.equal(partial.net, 8.5 * gb);
  assert.equal(partial.movement, 8.5 * gb);
  assert.equal(partial.observed, 4);
  assert.equal(partial.comparable, 2);
  assert.equal(partial.streak, 1);
  assert.equal(partial.complete, false);
  assert.equal(partial.candidate, false);
  assert.equal(activityLabel(partial), "采集不完整");
  assert.equal(partial.points[2].used, null);
  assert.equal(partial.points[2].delta, null);
  assert.equal(partial.points[3].delta, null);
  const short = activityFilters({ start: "9", end: "10" }, [...range].reverse());
  const [only] = activityRows(short.selected, [
    { batch_id: "9", account: "A", name: "A", department: "", status: "正常", actual_user: "A", used_bytes: String(108 * gb) },
    { batch_id: "10", account: "A", name: "A", department: "", status: "正常", actual_user: "A", used_bytes: String(107 * gb) },
  ], gb, 3);
  assert.equal(only.net, -1 * gb);
  assert.equal(only.movement, 1 * gb);
  assert.equal(only.comparable, 1);
});
