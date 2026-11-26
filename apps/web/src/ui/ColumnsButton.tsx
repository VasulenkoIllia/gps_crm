import { SettingOutlined, WarningOutlined } from "@ant-design/icons";
import { Button, Checkbox, Grid, Typography } from "antd";
import { useState } from "react";
import { errorMessage } from "./form-rules";
import { InfoModal } from "./InfoModal";

export interface ColumnChoice {
  key: string;
  label: string;
  isShown: boolean;
  // The column with the link to the card: always on the screen
  isLocked: boolean;
}

export interface ColumnsButtonProps {
  choices: ColumnChoice[];
  isDefault: boolean;
  // The view of the person is on its way: nothing to change yet
  isLoading: boolean;
  // The view of the person failed to load: the list stands in the standard one, and a change would overwrite theirs
  error: unknown;
  onRetry: () => void;
  onToggle: (key: string, isShown: boolean) => void;
  onReset: () => void;
}

const MOVE_HINT = "Щоб змінити порядок, перетягніть заголовок колонки в таблиці.";
const PHONE_MOVE_HINT =
  "Порядок колонок змінюється на комп'ютері: перетягніть заголовок колонки в таблиці. На телефоні назва завжди перша.";

function ColumnsMenu({ choices, isDefault, isLoading, error, onRetry, onToggle, onReset }: ColumnsButtonProps) {
  const isPhone = Grid.useBreakpoint().md === false;
  // A retry clears the error while it runs: the same block stays, so the focus stays on «Повторити»
  if (error || isLoading) {
    return (
      <div className="columns-menu" role="alert">
        <Typography.Text>
          {isLoading
            ? "Завантажую ваш вигляд списку"
            : `Не вдалося завантажити ваш вигляд списку: ${errorMessage(error)}`}
        </Typography.Text>
        <Button loading={isLoading} onClick={onRetry}>
          Повторити
        </Button>
      </div>
    );
  }
  return (
    <div className="columns-menu" role="group" aria-label="Колонки списку">
      <Typography.Text type="secondary">{isPhone ? PHONE_MOVE_HINT : MOVE_HINT}</Typography.Text>
      {choices.map((choice) => (
        <Checkbox
          key={choice.key}
          checked={choice.isShown}
          disabled={choice.isLocked}
          onChange={(event) => onToggle(choice.key, event.target.checked)}
        >
          {choice.label}
        </Checkbox>
      ))}
      <Button disabled={isDefault} onClick={onReset}>
        Стандартний вигляд
      </Button>
    </div>
  );
}

// D93, К4, О1: which columns a list shows, and back to the standard view. The order is set by dragging the headers.
// A dialog, not a popover: it takes the focus, closes on Escape and gives the focus back, so the keyboard reaches it.
export function ColumnsButton(props: ColumnsButtonProps) {
  const [isOpen, setOpen] = useState(false);
  const hasError = Boolean(props.error);
  return (
    <>
      <Button
        icon={hasError ? <WarningOutlined /> : <SettingOutlined />}
        danger={hasError}
        // Not before the view came: there is nothing of theirs to change yet
        disabled={props.isLoading}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {hasError ? "Колонки: не завантажено" : "Колонки"}
      </Button>
      <InfoModal title="Колонки" open={isOpen} onClose={() => setOpen(false)}>
        <ColumnsMenu {...props} />
      </InfoModal>
    </>
  );
}
