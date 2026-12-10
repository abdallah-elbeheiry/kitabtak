import { useEffect, useRef, useState, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { ChevronDown, ChevronRight, FilePlus2, FolderOpen, Menu, Pencil, Save, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const isTauri =
  typeof window !== "undefined" &&
  !!(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;

async function safeInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri) {
    throw new Error("Tauri is not available. Run with `tauri dev` or `tauri build`.");
  }
  return invoke<T>(cmd, args);
}

type TreeItem = {
  name: string;
  path: string;
  kind: "file" | "folder";
  children?: TreeItem[];
};

type KitabFile = {
  path: string;
  content: string;
};

type FileDialogState =
  | { mode: "rename"; path: string; value: string }
  | { mode: "create"; parent: string; value: string };

function buildTreeFromPaths(paths: string[]): TreeItem[] {
  const root: TreeItem[] = [];
  const insert = (items: TreeItem[], prefix: string, segments: string[]) => {
    const name = segments[0];
    const path = prefix ? `${prefix}/${name}` : name;
    if (segments.length === 1) {
      if (!items.some((i) => i.path === path)) {
        items.push({ name, path, kind: "file" });
      }
      return;
    }
    let folder = items.find((i) => i.kind === "folder" && i.path === path);
    if (!folder) {
      folder = { name, path, kind: "folder", children: [] };
      items.push(folder);
    }
    folder.children = folder.children ?? [];
    insert(folder.children, path, segments.slice(1));
  };
  for (const p of paths) {
    const segments = p.split("/").filter(Boolean);
    if (segments.length > 0) insert(root, "", segments);
  }
  const sortItems = (items: TreeItem[]) => {
    items.sort((a, b) => a.name.localeCompare(b.name));
    items.forEach((i) => {
      if (i.children) sortItems(i.children);
    });
  };
  sortItems(root);
  return root;
}

function parentPathOf(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx >= 0 ? path.slice(0, idx) : "";
}

function findFirstFile(items: TreeItem[]): string | null {
  for (const item of items) {
    if (item.kind === "file") return item.path;
    if (item.children) {
      const found = findFirstFile(item.children);
      if (found) return found;
    }
  }
  return null;
}

function TreeItemNode({
  item,
  expanded,
  onToggleFolder,
  onSelectChapter,
  onContextTarget,
}: {
  item: TreeItem;
  expanded: Set<string>;
  onToggleFolder: (path: string) => void;
  onSelectChapter: (path: string) => void;
  onContextTarget: (target: { path: string; kind: "file" | "folder" }) => void;
}) {
  const isFolderExpanded = item.kind === "folder" ? expanded.has(item.path) : false;
  const ext = item.kind === "file" ? item.name.split(".").pop() : undefined;

  if (item.kind === "folder") {
    return (
      <SidebarMenuItem key={item.path} className="my-1">
        <SidebarMenuButton
          type="button"
          variant="outline"
          onClick={() => onToggleFolder(item.path)}
          onContextMenu={() => onContextTarget({ path: item.path, kind: item.kind })}
          className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground"
        >
          <span className="shrink-0">
            {isFolderExpanded ? (
              <ChevronDown className="w-3 h-3" />
            ) : (
              <ChevronRight className="w-3 h-3" />
            )}
          </span>
          <span className="min-w-0 truncate">{item.name}</span>
        </SidebarMenuButton>
        {isFolderExpanded && item.children && (
          <SidebarMenuSub>
            {item.children.map((child) => (
              <TreeItemNode
                key={child.path}
                item={child}
                expanded={expanded}
                onToggleFolder={onToggleFolder}
                onSelectChapter={onSelectChapter}
                onContextTarget={onContextTarget}
              />
            ))}
          </SidebarMenuSub>
        )}
      </SidebarMenuItem>
    );
  }
  return (
    <SidebarMenuItem key={item.path} className="my-0">
      <SidebarMenuButton
        type="button"
        variant="outline"
        onClick={() => onSelectChapter(item.path)}
        onContextMenu={() => onContextTarget({ path: item.path, kind: item.kind })}
        className="flex items-center gap-2 text-sm px-2"
      >
        <span className="min-w-0 truncate">{item.name}</span>
        {ext && (
          <Badge variant="secondary" className="ml-auto shrink-0 text-[10px] uppercase tracking-wider px-1.5 py-0.5">
            {ext}
          </Badge>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function App() {
  const [tree, setTree] = useState<TreeItem[]>([]);
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [chapterText, setChapterText] = useState("");
  const saveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [recentProjects, setRecentProjects] = useState<string[]>([]);
  const [currentProject, setCurrentProject] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [sidebarWidthPercent, setSidebarWidthPercent] = useState(28); // 28%
  const [isResizing, setIsResizing] = useState(false);
  const [recentHeightPercent, setRecentHeightPercent] = useState(32);
  const [isResizingRecent, setIsResizingRecent] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const sidebarPx = (sidebarWidthPercent / 100) * windowWidth;
  const useBurgerMenu = sidebarOpen && sidebarPx < 180;
  const showProjectName =
    sidebarPx >= 230 || (useBurgerMenu && sidebarPx >= 150);
  const currentFileName = currentProject
    ?.split(/[\\/]/)
    .filter(Boolean)
    .pop();
  const projectDisplayName = currentFileName
    ? currentFileName.replace(/\.kitab$/i, "") || currentFileName
    : selectedChapter
      ? "Untitled"
      : "Chapters";
  const [contextTarget, setContextTarget] = useState<{
    path: string;
    kind: "file" | "folder";
  } | null>(null);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [fileDialog, setFileDialog] = useState<FileDialogState | null>(null);
  const [fileDialogError, setFileDialogError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const onToggleFolder = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const setErrorState = (err: unknown) => {
    setError(err instanceof Error ? err.message : String(err));
    setTimeout(() => {
      setError(null);
    }, 5000);
  };

  const loadProjectFiles = (files: KitabFile[], projectPath: string | null) => {
    const tree = buildTreeFromPaths(files.map((f) => f.path));
    setTree(tree);
    setExpanded(new Set());
    const firstFile = findFirstFile(tree);
    setSelectedChapter(firstFile);
    setChapterText(
      firstFile ? (files.find((f) => f.path === firstFile)?.content ?? "") : ""
    );
    setCurrentProject(projectPath);
  };

  const refreshRecents = async () => {
    const recents = await safeInvoke<string[]>("get_recent_projects");
    setRecentProjects(
      recents.filter((p) => p.toLowerCase().endsWith(".kitab"))
    );
  };

  useEffect(() => {
    const load = async () => {
      try {
        await refreshRecents();
      } catch {
        // No project is loaded on startup; recents are best-effort.
      }
    };
    load();
    return () => {
      if (saveTimeout.current) {
        clearTimeout(saveTimeout.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!selectedChapter) return;

    if (saveTimeout.current) {
      clearTimeout(saveTimeout.current);
    }

    saveTimeout.current = setTimeout(async () => {
      try {
        await safeInvoke<void>("write_chapter", {
          path: selectedChapter,
          content: chapterText,
        });
      } catch (err) {
        setErrorState(err);
      }
    }, 1500);

    return () => {
      if (saveTimeout.current) {
        clearTimeout(saveTimeout.current);
      }
    };
  }, [chapterText, selectedChapter]);

  const flushPendingSave = async () => {
    if (!selectedChapter) return;
    if (saveTimeout.current) {
      clearTimeout(saveTimeout.current);
      saveTimeout.current = null;
    }
    await safeInvoke<void>("write_chapter", {
      path: selectedChapter,
      content: chapterText,
    });
  };

  const handleChapterChange = async (path: string) => {
    if (path === selectedChapter) return;
    try {
      await flushPendingSave();
      setSelectedChapter(path);
      const text = await safeInvoke<string>("read_chapter", { path });
      setChapterText(text);
    } catch (err) {
      setErrorState(err);
    }
  };

  const handleOpenProjectPath = async (path: string) => {
    try {
      await flushPendingSave();
      const files = await safeInvoke<KitabFile[]>("open_kitab", { path });
      loadProjectFiles(files, path);
      await refreshRecents();
      setError(null);
    } catch (err) {
      setErrorState(err);
    }
  };

  const handleOpenProject = async () => {
    if (!isTauri) {
      setErrorState(new Error("Tauri is not available. Run with `tauri dev`."));
      return;
    }
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "Kitab", extensions: ["kitab"] }],
      });
      if (!selected || typeof selected !== "string" || selected.length === 0) return;
      await handleOpenProjectPath(selected);
    } catch (err) {
      setErrorState(err);
    }
  };

  const handleNewProject = async () => {
    if (!isTauri) {
      setErrorState(new Error("Tauri is not available. Run with `tauri dev`."));
      return;
    }
    try {
      await flushPendingSave();
      const files = await safeInvoke<KitabFile[]>("create_kitab");
      loadProjectFiles(files, null);
      setError(null);
    } catch (err) {
      setErrorState(err);
    }
  };

  const handleSaveProject = async () => {
    if (!isTauri) {
      setErrorState(new Error("Tauri is not available. Run with `tauri dev`."));
      return;
    }
    try {
      await flushPendingSave();
      let dest = currentProject;
      if (!dest) {
        const selected = await save({
          defaultPath: "project.kitab",
          filters: [{ name: "Kitab", extensions: ["kitab"] }],
        });
        if (!selected || typeof selected !== "string" || selected.length === 0) return;
        dest = selected.toLowerCase().endsWith(".kitab")
          ? selected
          : `${selected}.kitab`;
      }
      await safeInvoke<void>("save_kitab", { path: dest });
      setCurrentProject(dest);
      await refreshRecents();
      setError(null);
    } catch (err) {
      setErrorState(err);
    }
  };

  const refreshTree = async () => {
    const json = await safeInvoke<string>("list_chapters");
    const parsed: TreeItem[] = JSON.parse(json);
    setTree(parsed);
    return parsed;
  };

  const openNewFileDialog = (parent: string) => {
    setFileDialogError(null);
    setFileDialog({ mode: "create", parent, value: "" });
  };

  const openRenameDialog = (path: string) => {
    setFileDialogError(null);
    setFileDialog({
      mode: "rename",
      path,
      value: path.split("/").pop() ?? path,
    });
  };

  const submitFileDialog = async () => {
    if (!fileDialog) return;
    const name = fileDialog.value.trim();
    if (
      !name ||
      name.includes("/") ||
      name.includes("\\") ||
      name === "." ||
      name === ".."
    ) {
      setFileDialogError("Enter a valid file name without slashes.");
      return;
    }
    try {
      if (fileDialog.mode === "rename") {
        if (selectedChapter === fileDialog.path) await flushPendingSave();
        const parent = parentPathOf(fileDialog.path);
        const newPath = parent ? `${parent}/${name}` : name;
        if (newPath === fileDialog.path) {
          setFileDialog(null);
          return;
        }
        await safeInvoke<void>("rename_file", {
          oldPath: fileDialog.path,
          newPath,
        });
        await refreshTree();
        if (selectedChapter === fileDialog.path) setSelectedChapter(newPath);
      } else {
        const newPath = fileDialog.parent
          ? `${fileDialog.parent}/${name}`
          : name;
        await safeInvoke<void>("create_file", { path: newPath });
        await refreshTree();
        if (fileDialog.parent) {
          const parent = fileDialog.parent;
          setExpanded((prev) => new Set(prev).add(parent));
        }
        setSelectedChapter(newPath);
        setChapterText("");
      }
      setFileDialog(null);
      setFileDialogError(null);
      setError(null);
    } catch (err) {
      setFileDialogError(err instanceof Error ? err.message : String(err));
    }
  };

  const confirmDeleteFile = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    try {
      await safeInvoke<void>("delete_file", { path: target });
      const parsed = await refreshTree();
      if (selectedChapter === target) {
        const first = findFirstFile(parsed);
        setSelectedChapter(first);
        setChapterText(
          first ? await safeInvoke<string>("read_chapter", { path: first }) : ""
        );
      }
      setDeleteTarget(null);
    } catch (err) {
      setErrorState(err);
      setDeleteTarget(null);
    }
  };

  return (
    <>
    <SidebarProvider
      open={sidebarOpen}
      onOpenChange={setSidebarOpen}
      style={
        {
          "--sidebar-width": `${sidebarWidthPercent}%`,
        } as CSSProperties
      }
    >
      <div
        className="flex h-screen w-full"
        onMouseMove={(e) => {
          if (isResizing) {
            const newPercent = (e.clientX / window.innerWidth) * 100;
            setSidebarWidthPercent(Math.min(Math.max(newPercent, 15), 45));
          }
          if (isResizingRecent) {
            const newPercent =
              ((window.innerHeight - e.clientY) / window.innerHeight) * 100;
            setRecentHeightPercent(Math.min(Math.max(newPercent, 18), 65));
          }
        }}
        onMouseUp={() => {
          setIsResizing(false);
          setIsResizingRecent(false);
        }}
        onMouseLeave={() => {
          setIsResizing(false);
          setIsResizingRecent(false);
        }}
      >
        {/* Definite-width wrapper: a percentage --sidebar-width cannot resolve
            against shadcn's shrink-to-fit gap element (it collapses to 0). */}
        <div
          className={cn(
            sidebarOpen ? "w-[var(--sidebar-width)]" : "w-12",
            "shrink-0 max-md:w-0 [&>div>div:first-child]:w-full! [&>div>div:first-child]:transition-none",
            !isResizing && "transition-[width] duration-200"
          )}
        >
        <Sidebar
          collapsible="icon"
          className={cn(
            "shrink-0 overflow-hidden border-r border-sidebar-border",
            isResizing && "transition-none"
          )}
        >
          <SidebarHeader className="flex-row flex-wrap items-center gap-1 px-3 shrink-0 group-data-[collapsible=icon]:flex-col">
            {showProjectName && (
              <span
                className="mr-auto min-w-0 flex-1 truncate font-semibold text-sidebar-foreground group-data-[collapsible=icon]:hidden"
                title={projectDisplayName}
              >
                {projectDisplayName}
              </span>
            )}
            <SidebarTrigger
              className="h-8 w-8 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              title="Toggle Sidebar"
            />
            {useBurgerMenu ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    title="More actions"
                  >
                    <Menu className="w-4 h-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onSelect={() => void handleOpenProject()}
                  >
                    <FolderOpen className="mr-2 h-4 w-4" />
                    Open Project
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void handleNewProject()}>
                    <FilePlus2 className="mr-2 h-4 w-4" />
                    New Project
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!selectedChapter}
                    onSelect={() => void handleSaveProject()}
                  >
                    <Save className="mr-2 h-4 w-4" />
                    Save Project
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleOpenProject}
                  className="h-8 w-8 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  title="Open Project"
                >
                  <FolderOpen className="w-4 h-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleNewProject}
                  className="h-8 w-8 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  title="New Project"
                >
                  <FilePlus2 className="w-4 h-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleSaveProject}
                  disabled={!selectedChapter}
                  className="h-8 w-8 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  title={currentProject ? "Save Project" : "Save Project As…"}
                >
                  <Save className="w-4 h-4" />
                </Button>
              </>
            )}
          </SidebarHeader>

          <ContextMenu open={contextMenuOpen} onOpenChange={setContextMenuOpen}>
            <ContextMenuTrigger asChild>
              <SidebarContent
                className="flex-1 min-h-0 shrink-0 group-data-[collapsible=icon]:hidden"
                onContextMenuCapture={() => setContextTarget(null)}
              >
                <ScrollArea className="h-full p-2 space-y-1">
                  <SidebarMenu>
                    {tree.map((item) => (
                      <TreeItemNode
                        key={item.path}
                        item={item}
                        expanded={expanded}
                        onToggleFolder={onToggleFolder}
                        onSelectChapter={handleChapterChange}
                        onContextTarget={setContextTarget}
                      />
                    ))}
                  </SidebarMenu>
                </ScrollArea>
              </SidebarContent>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem
                onSelect={() => {
                  openNewFileDialog(
                    !contextTarget
                      ? ""
                      : contextTarget.kind === "folder"
                        ? contextTarget.path
                        : parentPathOf(contextTarget.path)
                  );
                }}
              >
                <FilePlus2 className="mr-2 h-4 w-4" />
                New File
              </ContextMenuItem>
              <ContextMenuItem
                disabled={contextTarget?.kind !== "file"}
                onSelect={() => {
                  if (contextTarget?.kind === "file") {
                    openRenameDialog(contextTarget.path);
                  }
                }}
              >
                <Pencil className="mr-2 h-4 w-4" />
                Rename
              </ContextMenuItem>
              <ContextMenuItem
                disabled={contextTarget?.kind !== "file"}
                onSelect={() => {
                  if (contextTarget?.kind === "file") {
                    setDeleteTarget(contextTarget.path);
                  }
                }}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>

          {recentProjects.length > 0 && (
            <>
              {/* Drag to resize the Recent Projects pane */}
              <div
                className="h-1 shrink-0 cursor-ns-resize bg-border hover:bg-primary/50 group-data-[collapsible=icon]:hidden"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setIsResizingRecent(true);
                }}
                title="Drag to resize Recent Projects"
              />
              <div
                className="flex min-h-0 shrink-0 flex-col group-data-[collapsible=icon]:hidden"
                style={{ height: `${recentHeightPercent}%` }}
              >
                <h3 className="px-3 pt-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Recent projects
                </h3>
                <ScrollArea className="min-h-0 flex-1 px-3 pb-3">
                  <div className="space-y-1 pt-2">
                    {recentProjects.map((project) => {
                      const isCurrent = currentProject === project;
                      return (
                        <Button
                          type="button"
                          key={project}
                          variant={isCurrent ? "default" : "outline"}
                          size="sm"
                          onClick={() => handleOpenProjectPath(project)}
                          className={cn(
                            "w-full justify-start text-xs px-2 truncate",
                            isCurrent
                              ? "bg-primary text-primary-foreground"
                              : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                          )}
                        >
                          <span className="min-w-0 truncate">{project}</span>
                        </Button>
                      );
                    })}
                  </div>
                </ScrollArea>
              </div>
            </>
          )}
        </Sidebar>
        </div>

        {/* Resize handle (hidden when collapsed or on mobile, where the sidebar is a sheet) */}
        {sidebarOpen && (
          <div
            className="hidden w-1 cursor-ew-resize bg-border hover:bg-primary/50 shrink-0 md:block"
            onMouseDown={(e) => {
              e.preventDefault();
              setIsResizing(true);
            }}
          />
        )}

        {/* Editor takes the remaining space */}
        <SidebarInset className="flex flex-col min-w-0 flex-1">
          {error && (
            <Alert variant="destructive" className="m-2">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {selectedChapter ? (
            <Textarea
              className="flex-1 w-full h-full min-h-0 resize-none border-0 rounded-none focus-visible:ring-0 p-6 font-mono text-sm"
              value={chapterText}
              onChange={(e) => setChapterText(e.target.value)}
              spellCheck={false}
            />
          ) : (
            <div className="flex items-center justify-center h-full text-muted-foreground">
              No chapter selected
            </div>
          )}
        </SidebarInset>
      </div>
    </SidebarProvider>

    <Dialog
      open={fileDialog !== null}
      onOpenChange={(open) => {
        if (!open) {
          setFileDialog(null);
          setFileDialogError(null);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {fileDialog?.mode === "rename" ? "Rename File" : "New File"}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          <Input
            autoFocus
            value={fileDialog?.value ?? ""}
            placeholder="name.txt"
            onChange={(e) => {
              if (fileDialog) {
                setFileDialog({ ...fileDialog, value: e.target.value });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submitFileDialog();
            }}
          />
          {fileDialog?.mode === "create" && fileDialog.parent && (
            <p className="text-xs text-muted-foreground">
              Inside folder: {fileDialog.parent}
            </p>
          )}
          {fileDialogError && (
            <p className="text-sm text-destructive">{fileDialogError}</p>
          )}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setFileDialog(null);
              setFileDialogError(null);
            }}
          >
            Cancel
          </Button>
          <Button type="button" onClick={() => void submitFileDialog()}>
            {fileDialog?.mode === "rename" ? "Rename" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <AlertDialog
      open={deleteTarget !== null}
      onOpenChange={(open) => {
        if (!open) setDeleteTarget(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete file?</AlertDialogTitle>
          <AlertDialogDescription>
            Delete {deleteTarget} from this project? This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => void confirmDeleteFile()}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}

export default App;
