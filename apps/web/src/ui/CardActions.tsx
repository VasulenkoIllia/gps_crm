import { DownOutlined } from "@ant-design/icons";
import { Button, Dropdown, type GetRef, type MenuProps } from "antd";
import { useRef, useState } from "react";
import type { RowAction } from "./RowActions";

interface CardMenuProps<K extends string> {
  word: string;
  rowName: string;
  actions: RowAction<K>[];
  onAction: (key: K) => void;
}

function CardMenu<K extends string>({ word, rowName, actions, onAction }: CardMenuProps<K>) {
  const button = useRef<GetRef<typeof Button>>(null);
  const [isOpen, setOpen] = useState(false);
  if (actions.length === 0) return null;
  const items = actions.map(({ key, label }) => ({ key, label }));
  // Items are nouns («Тариф»), so the menu carries the word of its button for a screen reader
  const name = `${word}: ${rowName}`;
  const choose: MenuProps["onClick"] = ({ key }) => {
    // As in a row: a form hands the focus back to what held it, and a menu item is gone by then
    button.current?.focus();
    onAction(key as K);
  };
  return (
    <Dropdown
      trigger={["click"]}
      open={isOpen}
      onOpenChange={setOpen}
      menu={{ items, onClick: choose, "aria-label": name }}
    >
      {/* The visible word first, so a voice command by the word finds it (WCAG 2.5.3) */}
      <Button ref={button} aria-label={name} aria-haspopup="menu" aria-expanded={isOpen}>
        {word} <DownOutlined />
      </Button>
    </Dropdown>
  );
}

interface CardActionsProps<K extends string> {
  rowName: string;
  // D96, М1: every change of the card under one «Змінити», in the order of need (05-ui-standard.md §5.2)
  edits: RowAction<K>[];
  // The record itself under «Ще»: archive, restore, delete
  more: RowAction<K>[];
  onAction: (key: K) => void;
}

// The head of a card: the same «Змінити» and «Ще» in a client and an object
export function CardActions<K extends string>({ rowName, edits, more, onAction }: CardActionsProps<K>) {
  if (edits.length === 0 && more.length === 0) return null;
  return (
    <div className="detail-actions">
      <CardMenu word="Змінити" rowName={rowName} actions={edits} onAction={onAction} />
      <CardMenu word="Ще" rowName={rowName} actions={more} onAction={onAction} />
    </div>
  );
}
