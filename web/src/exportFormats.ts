// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// What a message can be saved as (26.12.45). On its own, so the menu doesn't load the code that
// makes the files until one is asked for.

export type ExportFormat = 'png' | 'jpg' | 'jxl' | 'pdf' | 'docx';

export const EXPORT_FORMATS: { format: ExportFormat; label: string; ext: string; mime: string }[] = [
  { format: 'pdf', label: 'PDF', ext: 'pdf', mime: 'application/pdf' },
  { format: 'docx', label: 'Word document (.docx)', ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  { format: 'png', label: 'Picture (PNG)', ext: 'png', mime: 'image/png' },
  { format: 'jpg', label: 'Picture (JPG)', ext: 'jpg', mime: 'image/jpeg' },
  { format: 'jxl', label: 'Picture (JPEG XL)', ext: 'jxl', mime: 'image/jxl' },
];
