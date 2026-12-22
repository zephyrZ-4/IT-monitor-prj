export type PreviewRow = {
  stepKey: string;
  step: string;
  criterion: string;
};

export type PreviewGroup = {
  functionNumber: string;
  functionName: string;
  procedureId: string;
  requirements: string;
  caseIds: string;
  testCases: string;
  configFiles: string;
  objective: string;
  description: string;
  rows: PreviewRow[];
};

export type ParseWarning = {
  code: string;
  message: string;
  functionName?: string;
  sourceText?: string;
};

export type PendingCriterion = {
  id: string;
  text: string;
  candidateSteps: string[];
  functionName: string;
};

export type ConversionResult = {
  status: "success" | "needs_confirmation" | "error" | "cancelled";
  taskId?: string;
  fileName?: string;
  functionCount?: number;
  stepCount?: number;
  imagePlacementCount?: number;
  uploadedAssetCount?: number;
  preview?: PreviewGroup[];
  previewHeaders?: string[];
  tablePreview?: Array<{ key: string; rows: Array<Record<string, string>> }>;
  rowLabel?: string;
  warnings?: ParseWarning[];
  pendingCriteria?: PendingCriterion[];
  message?: string;
};
