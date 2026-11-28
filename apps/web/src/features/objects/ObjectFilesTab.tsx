import { UploadOutlined } from "@ant-design/icons";
import {
  isViewableFile,
  OBJECT_FILE_HINT,
  OBJECT_FILES_FULL_TEXT,
  OBJECT_FILES_MAX,
  type ObjectCard,
  type ObjectFile,
} from "@gps_crm/shared";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Upload } from "antd";
import { useId, useMemo, useState } from "react";
import { formatBytes } from "../../lib/format";
import { useCan } from "../../lib/session";
import { DataTable, DateTimeText, ExternalLink, RowActions, type DataTableColumn } from "../../ui";
import { refreshClients } from "../subscribers/subscribers.api";
import { useConfirmedAction } from "../subscribers/useConfirmedAction";
import {
  notLoadedText,
  OBJECT_FILE_TYPES,
  PROBLEM_MESSAGE_SECONDS,
  problemsText,
  uploadObjectFiles,
} from "./object-files";
import { fetchObjectFiles, objectFileUrl, objectFilesKey, removeObjectFile } from "./objects.api";

// A photo or a PDF opens in a new tab; a table a browser can only save. `download` keeps the card where it is when the
// answer is a refusal (the session ended, the file was taken off meanwhile) instead of showing it in place of the card.
function FileLink({ objectId, file }: { objectId: string; file: ObjectFile }) {
  if (isViewableFile(file.mime)) {
    return <ExternalLink href={objectFileUrl(objectId, file.id, "inline")}>{file.name}</ExternalLink>;
  }
  return (
    <a href={objectFileUrl(objectId, file.id, "attachment")} download>
      {file.name}
    </a>
  );
}

function columnsOf(
  objectId: string,
  canChange: boolean,
  onRemove: (file: ObjectFile) => void,
): DataTableColumn<ObjectFile>[] {
  return [
    { title: "Файл", key: "name", render: (_, row) => <FileLink objectId={objectId} file={row} /> },
    { title: "Розмір", key: "size", render: (_, row) => formatBytes(row.size) },
    {
      title: "Додано",
      key: "uploadedAt",
      render: (_, row) => (
        <>
          <DateTimeText value={row.uploadedAt} />
          {row.uploadedByName && <div className="table-note">{row.uploadedByName}</div>}
        </>
      ),
    },
    {
      title: <span className="visually-hidden">Дії</span>,
      key: "actions",
      render: (_, row) => (
        <RowActions
          rowName={row.name}
          actions={canChange ? [{ key: "remove", label: "Прибрати" }] : []}
          onAction={() => onRemove(row)}
        />
      ),
    },
  ];
}

// Keyed by the object, so that the button stays busy when the tab is left and opened again in the middle of it
function useFileUpload(objectId: string, onProgress: (done: number, total: number) => void) {
  const client = useQueryClient();
  const { message } = App.useApp();
  const mutationKey = [...objectFilesKey(objectId), "upload"];
  const upload = useMutation({
    mutationKey,
    mutationFn: ({ files, free }: { files: File[]; free: number }) =>
      uploadObjectFiles(objectId, files, { free, onProgress }),
    onSuccess: (outcome) => {
      if (outcome.failed === 0) {
        void message.success(`Додано файлів: ${outcome.added}`);
        return;
      }
      const content =
        outcome.added > 0
          ? `Додано файлів: ${outcome.added}, ${notLoadedText(outcome)}`
          : `Не додано жодного файлу: ${problemsText(outcome)}`;
      void message.warning({ content, duration: PROBLEM_MESSAGE_SECONDS });
    },
    onSettled: () => refreshClients(client),
  });
  return { upload, isBusy: useIsMutating({ mutationKey }) > 0 };
}

// objects.md П28: who sees the object sees its files; who changes it adds and takes them off, while it is not archived
export function ObjectFilesTab({ card }: { card: ObjectCard }) {
  const canChange = useCan("objects.write") && !card.isArchived;
  const hintId = useId();
  const [progress, setProgress] = useState<string | null>(null);
  const files = useQuery({
    queryKey: objectFilesKey(card.id),
    queryFn: ({ signal }) => fetchObjectFiles(card.id, signal),
  });
  const { upload, isBusy } = useFileUpload(card.id, (done, total) =>
    setProgress(done < total ? `Завантажую ${done + 1} з ${total}` : null),
  );
  const confirm = useConfirmedAction();
  const ask = confirm.ask;
  const count = files.data?.items.length ?? 0;
  const isFull = count >= OBJECT_FILES_MAX;
  const columns = useMemo(
    () =>
      columnsOf(card.id, canChange, (file) =>
        ask({
          title: `Прибрати файл «${file.name}»?`,
          consequence: "Файл зникне з картки об'єкта, а в журналі дій лишиться запис про це.",
          actionLabel: "Прибрати",
          doneText: "Файл прибрано",
          isDanger: true,
          run: () => removeObjectFile(card.id, file.id),
        }),
      ),
    [card.id, canChange, ask],
  );

  return (
    <>
      {canChange && (
        <div className="tab-actions">
          <span id={hintId} className="tab-actions-note">
            {isFull ? OBJECT_FILES_FULL_TEXT : OBJECT_FILE_HINT}
          </span>
          <Upload
            accept={OBJECT_FILE_TYPES}
            multiple
            showUploadList={false}
            fileList={[]}
            disabled={isFull || isBusy || !files.data}
            // Called once for each chosen file with the whole choice: the first one sends them all
            beforeUpload={(file, chosen) => {
              if (file.uid === chosen[0]?.uid) upload.mutate({ files: chosen, free: OBJECT_FILES_MAX - count });
              return false;
            }}
          >
            <Button
              icon={<UploadOutlined />}
              loading={isBusy}
              disabled={isFull || !files.data}
              aria-describedby={hintId}
            >
              {/* Back on the tab in the middle of it the count is gone with the old one, the work is not */}
              {isBusy ? (progress ?? "Завантажую файли") : "Додати файли"}
            </Button>
          </Upload>
        </div>
      )}
      <DataTable
        rows={files.data?.items}
        columns={columns}
        rowKey="id"
        error={files.error}
        empty="Файлів немає"
        onRetry={() => void files.refetch()}
      />
      {confirm.dialog}
    </>
  );
}
