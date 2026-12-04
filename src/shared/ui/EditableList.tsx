"use client";

import { Fragment, type ReactNode } from "react";

import RowActions, { type RowActionsLabels } from "./RowActions";
import { useEditableCollection } from "./use-editable-collection";

type FormProps<T, P> = {
  editing: T | null;
  onSubmit: (payload: P) => void;
  onCancelEdit: () => void;
};

type Props<T extends { id: string }, P> = {
  items: readonly T[];
  /** Accessible name of the list. */
  listLabel: string;
  /** Shown instead of the list when there are no items. */
  emptyText: string;
  /** Texts of a row's actions, with the item's name in their accessible names. */
  rowLabels: (item: T) => RowActionsLabels;
  /** A row's content; `actions` (edit / delete with confirmation) goes wherever the row wants it. */
  renderItem: (item: T, actions: ReactNode) => ReactNode;
  /** The create/edit form: it edits `editing`, or creates when it is `null`. */
  renderForm: (form: FormProps<T, P>) => ReactNode;
  save: (id: string | null, payload: P) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  submitting: boolean;
  /** The last mutation's error, already translated. */
  error: string | null;
  /** Whether a row offers "edit" (defaults to every row); the others can only be deleted. */
  canEdit?: (item: T) => boolean;
};

/**
 * An editable list with its create/edit form (a position's lots, income entries): the rows with
 * edit and delete-with-confirmation, the item being edited highlighted, the API error, and the
 * form below. Each caller only says what a row and the form look like.
 *
 * The two "render" props are functions rather than child elements because what they draw
 * depends on state that lives in here (which item, which actions, which item is being edited).
 */
export default function EditableList<T extends { id: string }, P>({
  items,
  listLabel,
  emptyText,
  rowLabels,
  renderItem,
  renderForm,
  save,
  remove,
  submitting,
  error,
  canEdit = () => true,
}: Props<T, P>) {
  const rows = useEditableCollection<T, P>({ save, remove });

  return (
    <div className="flex flex-col gap-4">
      {items.length === 0 ? (
        <p className="text-sm text-muted">{emptyText}</p>
      ) : (
        <ul aria-label={listLabel} className="flex flex-col">
          {items.map((item) => {
            const actions = (
              <RowActions
                labels={rowLabels(item)}
                confirming={rows.confirmingId === item.id}
                busy={submitting}
                onEdit={canEdit(item) ? () => rows.startEdit(item) : undefined}
                onAskDelete={() => rows.askDelete(item.id)}
                onCancelDelete={rows.cancelDelete}
                onConfirmDelete={() => void rows.confirmDelete(item.id)}
              />
            );
            return (
              <li
                key={item.id}
                className={`flex flex-col gap-1.5 border-b border-border py-3 last:border-0 ${
                  rows.editing?.id === item.id ? "rounded-lg bg-surface-2 px-2" : ""
                }`}
              >
                {renderItem(item, actions)}
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <p role="alert" className="text-sm text-warning">
          {error}
        </p>
      )}

      {/* The `key` forces a remount when switching the edited item (or going back to create). */}
      <Fragment key={rows.editing?.id ?? "add"}>
        {renderForm({
          editing: rows.editing,
          onSubmit: (payload) => void rows.submit(payload),
          onCancelEdit: rows.cancelEdit,
        })}
      </Fragment>
    </div>
  );
}
