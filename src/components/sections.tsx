import { ChevronRight, FolderPlus, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { addSection, removeSection, renameSection, sectionsInOrder } from "../lib/actions";
import { useColl } from "../lib/store";
import type { Book } from "../lib/model";
import { Button, cn, toast, useConfirm } from "./ui";

/**
 * Your own sections, nested as deep as you like. A book sits in one; a section's shelf shows
 * everything in it and in the sections inside it, the way a real shelf does.
 */
export function Sections({ books, selected, onSelect }: { books: Book[]; selected: string | null; onSelect: (id: string | null) => void }) {
  useColl("sections");
  const confirm = useConfirm();
  const list = sectionsInOrder();
  const [adding, setAdding] = useState<{ parentId?: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  // How many books sit in a section, counting the ones in the sections inside it.
  const countFor = (id: string): number => {
    const children = list.filter(x => x.section.parentId === id).map(x => x.section.id);
    return books.filter(b => b.sectionId === id).length + children.reduce((n, c) => n + countFor(c), 0);
  };
  const unshelved = books.filter(b => !b.sectionId).length;

  const del = async (id: string, name: string) => {
    const ok = await confirm({
      title: `Delete the "${name}" section?`,
      body: "The books in it are kept — they move up to the section above, or become unshelved.",
      confirm: "Delete section",
      danger: true,
    });
    if (ok) { removeSection(id); if (selected === id) onSelect(null); toast("Section deleted. The books are still here."); }
  };

  return (
    <div className="space-y-0.5">
      <Row label="Everything" count={books.length} active={selected === null} onClick={() => onSelect(null)} depth={0} />
      {list.map(({ section, depth }) => (
        <div key={section.id} className="group/row relative">
          {editing === section.id ? (
            <NameInput initial={section.name} depth={depth}
              onDone={name => { if (name) renameSection(section.id, name); setEditing(null); }} />
          ) : (
            <Row label={section.name} count={countFor(section.id)} active={selected === section.id} depth={depth}
              onClick={() => onSelect(section.id)}
              actions={
                <>
                  <IconBtn label={`Add a section inside ${section.name}`} onClick={() => setAdding({ parentId: section.id })}><FolderPlus size={12} /></IconBtn>
                  <IconBtn label={`Rename ${section.name}`} onClick={() => setEditing(section.id)}><Pencil size={12} /></IconBtn>
                  <IconBtn label={`Delete ${section.name}`} onClick={() => void del(section.id, section.name)}><Trash2 size={12} /></IconBtn>
                </>
              } />
          )}
          {adding?.parentId === section.id && (
            <NameInput initial="" depth={depth + 1}
              onDone={name => { if (name) { const s = addSection(name, section.id); if (s) onSelect(s.id); } setAdding(null); }} />
          )}
        </div>
      ))}
      {unshelved > 0 && <Row label="Unshelved" count={unshelved} active={selected === "none"} onClick={() => onSelect("none")} depth={0} muted />}
      {adding && !adding.parentId && (
        <NameInput initial="" depth={0} onDone={name => { if (name) { const s = addSection(name); if (s) onSelect(s.id); } setAdding(null); }} />
      )}
      <Button variant="ghost" size="sm" className="mt-1.5 w-full justify-start" onClick={() => setAdding({})}>
        <FolderPlus size={13} /> New section
      </Button>
    </div>
  );
}

function Row({ label, count, active, onClick, depth, actions, muted }: {
  label: string; count: number; active: boolean; onClick: () => void; depth: number; actions?: React.ReactNode; muted?: boolean;
}) {
  return (
    <div className={cn("flex items-center rounded-lg pr-1 transition", active ? "bg-surface-2" : "hover:bg-surface-2")}>
      <button onClick={onClick} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 pl-2 text-left text-[13px]"
        style={{ paddingLeft: 8 + depth * 13 }}>
        {depth > 0 && <ChevronRight size={11} className="shrink-0 text-faint" />}
        <span className={cn("min-w-0 flex-1 truncate", active && "font-medium", muted && "text-muted")}>{label}</span>
        <span className="tabular shrink-0 text-[11px] text-faint">{count}</span>
      </button>
      {/* Always there on a touch screen: there is no hover to reveal them with. */}
      {actions && <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition focus-within:opacity-100 group-hover/row:opacity-100 max-sm:opacity-100">{actions}</span>}
    </div>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} title={label}
      className="grid size-6 place-items-center rounded text-faint hover:bg-surface-3 hover:text-fg">{children}</button>
  );
}

function NameInput({ initial, depth, onDone }: { initial: string; depth: number; onDone: (name: string | null) => void }) {
  const [v, setV] = useState(initial);
  return (
    <form onSubmit={e => { e.preventDefault(); onDone(v.trim() || null); }} style={{ paddingLeft: 8 + depth * 13 }} className="py-0.5 pr-1">
      <input autoFocus value={v} onChange={e => setV(e.target.value)} onBlur={() => onDone(v.trim() || null)}
        onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); onDone(null); } }}
        placeholder="Section name" aria-label="Section name"
        className="field h-8 py-0 text-[13px]" />
    </form>
  );
}
