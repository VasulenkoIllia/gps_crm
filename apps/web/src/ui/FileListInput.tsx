import { DeleteOutlined, UploadOutlined } from "@ant-design/icons";
import { App, Button, Upload, type ButtonProps } from "antd";
import { useEffect, useRef } from "react";

type FieldAria = Pick<ButtonProps, "aria-describedby" | "aria-invalid" | "aria-required">;

interface FileListInputProps extends FieldAria {
  id?: string;
  // The field's label reaches only the hidden input, and a screen reader would say just «Обрати файли»
  label: string;
  accept: string;
  maxCount: number;
  value?: File[];
  onChange?: (files: File[]) => void;
}

// A row keeps its key while the files above it are taken off, so that only the row taken off leaves the page
const fileKeys = new WeakMap<File, number>();
let lastFileKey = 0;
function keyOf(file: File): number {
  const known = fileKeys.get(file);
  if (known !== undefined) return known;
  lastFileKey += 1;
  fileKeys.set(file, lastFileKey);
  return lastFileKey;
}

// Several files as a form holds them, as FileInput holds one: they go to the server when the form is saved. A choice
// adds to the list, and each file has its own button with its name (05-ui-standard.md §5.9). What does not fit is
// said, not dropped in silence.
export function FileListInput({ id, label, accept, maxCount, value = [], onChange, ...aria }: FileListInputProps) {
  const { message } = App.useApp();
  const root = useRef<HTMLDivElement>(null);
  // The button of a file taken off leaves with it: the focus goes to the file that took its place, or the one above,
  // or back to the choice, rather than to the start of the page. Found in the page, since antd buttons keep the first
  // ref they were given
  const focusAfterRemove = useRef<number | null>(null);

  useEffect(() => {
    const at = focusAfterRemove.current;
    if (at === null || !root.current) return;
    focusAfterRemove.current = null;
    const removeButtons = root.current.querySelectorAll<HTMLButtonElement>("li button");
    (removeButtons[Math.min(at, removeButtons.length - 1)] ?? root.current.querySelector("button"))?.focus();
  }, [value]);

  function add(chosen: File[]) {
    const free = Math.max(0, maxCount - value.length);
    if (chosen.length > free)
      void message.warning(`Можна додати до ${maxCount} файлів: ще ${chosen.length - free} не додано`);
    if (free > 0) onChange?.([...value, ...chosen.slice(0, free)]);
  }

  function remove(index: number) {
    focusAfterRemove.current = index;
    onChange?.(value.filter((_, at) => at !== index));
  }

  return (
    <div ref={root}>
      <Upload
        id={id}
        accept={accept}
        multiple
        showUploadList={false}
        fileList={[]}
        // Called once for each chosen file with the whole choice: the first one adds them all
        beforeUpload={(file, chosen) => {
          if (file.uid === chosen[0]?.uid) add(chosen);
          return false;
        }}
      >
        <Button icon={<UploadOutlined />} aria-label={`${label}: обрати файли`} {...aria}>
          Обрати файли
        </Button>
      </Upload>
      {value.length > 0 && (
        // role: a list without its marks is no list to Safari and VoiceOver
        <ul className="file-list" role="list" aria-label={label}>
          {value.map((file, index) => (
            <li key={keyOf(file)} className="file-list-item">
              <span className="file-list-name">{file.name}</span>
              <Button
                type="text"
                icon={<DeleteOutlined />}
                aria-label={`Прибрати ${file.name}`}
                onClick={() => remove(index)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
