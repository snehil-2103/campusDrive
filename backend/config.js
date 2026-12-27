export const config = {
  tenantQuotaBytes: 15 * 1024 * 1024,
  shareExpiryMinutes: 10,
  versionsKept: 3,
  allowedFileTypes: {
    ".pdf": { mimeType: "application/pdf", signature: "%PDF-" },
    ".png": { mimeType: "image/png", signature: "89504e470d0a1a0a" },
    ".jpg": { mimeType: "image/jpeg", signature: "ffd8ff" },
    ".jpeg": { mimeType: "image/jpeg", signature: "ffd8ff" },
    ".docx": {
      mimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      signature: "504b0304",
    },
  },
};
