import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App } from "antd";
import { ConfirmAction, errorMessage } from "../../ui";
import { restoreBatch } from "../activity/activity.api";
import { refreshAfterChange } from "./references.api";

const RESTORE_CONSEQUENCE =
  "Запис знову з'явиться у виборі в нових формах. Разом із ним повернуться записи, деактивовані з ним одночасно.";

interface RestoreReferenceProps {
  row: { name: string; archiveBatchId: string | null } | null;
  onClose: () => void;
}

// D96, Д5: the package of the archive brought back from the row of its record, as the screen «Архів» does it: the whole
// package and a parent first (references.md П4), so a refusal says which record to restore before this one
export function RestoreReference({ row, onClose }: RestoreReferenceProps) {
  const client = useQueryClient();
  const { message } = App.useApp();
  const restore = useMutation({
    mutationFn: (batchId: string) => restoreBatch(batchId),
    onSuccess: () => {
      refreshAfterChange(client);
      onClose();
      void message.success("Запис відновлено");
    },
    onError: (error) => {
      refreshAfterChange(client);
      onClose();
      void message.error(errorMessage(error));
    },
  });

  return (
    <ConfirmAction
      title={`Відновити: ${row?.name ?? ""}?`}
      consequence={RESTORE_CONSEQUENCE}
      actionLabel="Відновити"
      isDanger={false}
      open={row !== null}
      isPending={restore.isPending}
      onConfirm={() => row?.archiveBatchId && restore.mutate(row.archiveBatchId)}
      onClose={onClose}
    />
  );
}
