import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { ChevronDown, ChevronRight, FolderOpen, Save, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarProvider,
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
}: {
  item: TreeItem;
  expanded: Set<string>;
  onToggleFolder: (path: string) => void;
  onSelectChapter: (path: string) => void;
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
          className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground"
        >
          <span className="shrink-0">
            {isFolderExpanded ? (
              <ChevronDown className="w-3 h-3" />
            ) : (
              <ChevronRight className="w-3 h-3" />
            )}
          </span>
          {item.name}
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
        className="flex items-center gap-2 text-sm px-2"
      >
        {item.name}
        {ext && (
          <Badge variant="secondary" className="ml-auto text-[10px] uppercase tracking-wider px-1.5 py-0.5">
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
  const [sidebarWidth, setSidebarWidth] = useState(25);
  const [isResizing, setIsResizing] = useState(false);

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

  const reloadProject = useCallback(async () => {
    try {
      await safeInvoke<void>("init_project");
      const json = await safeInvoke<string>("list_chapters");
      const parsed: TreeItem[] = JSON.parse(json);
      setTree(parsed);
      const recents = await safeInvoke<string[]>("get_recent_projects");
      setRecentProjects(recents);
      const proj = await safeInvoke<string>("get_current_project_cmd");
      setCurrentProject(proj);
      const firstFile = findFirstFile(parsed);
      if (firstFile) {
        setSelectedChapter(firstFile);
        const text = await safeInvoke<string>("read_chapter", { path: firstFile });
        setChapterText(text);
      } else {
        setSelectedChapter(null);
        setChapterText("");
      }
    } catch (err) {
      setErrorState(err);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      await reloadProject();
      if (!mounted) return;
    };
    load();
    return () => {
      mounted = false;
      if (saveTimeout.current) {
        clearTimeout(saveTimeout.current);
      }
    };
  }, [reloadProject]);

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

  const handleChapterChange = async (path: string) => {
    setSelectedChapter(path);
    try {
      const text = await safeInvoke<string>("read_chapter", { path });
      setChapterText(text);
    } catch (err) {
      setErrorState(err);
    }
  };

  const handleSetProject = async (path: string) => {
    try {
      await safeInvoke<void>("set_project", { path });
      await reloadProject();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorState(msg);
      setTree([]);
      setSelectedChapter(null);
      setChapterText("");
      setCurrentProject(null);
      setError(null);
    }
  };

  const handleChooseFolder = async () => {
    if (!isTauri) {
      setErrorState(new Error("Tauri is not available. Run with `tauri dev`."));
      return;
    }
    try {
      const selected = await open({ directory: true });
      if (!selected || typeof selected !== "string" || selected.length === 0) return;
      await handleSetProject(selected);
    } catch (err) {
      setErrorState(err);
    }
  };

  const handleImportFolder = async () => {
    if (!isTauri) {
      setErrorState(new Error("Tauri is not available. Run with `tauri dev`."));
      return;
    }
    try {
      const selected = await open({ directory: true });
      if (!selected || typeof selected !== "string" || selected.length === 0) return;
      await handleSetProject(selected);
    } catch (err) {
      setErrorState(err);
    }
  };

  const handleExportFolder = async () => {
    setError(null);
  };

  return (
    <SidebarProvider>
      <div
        className="flex h-screen w-full"
        onMouseMove={(e) => {
          if (!isResizing) return;
          setSidebarWidth((prev) =>
            Math.min(Math.max(prev + (e.movementX / window.innerWidth) * 100, 15), 50)
          );
        }}
        onMouseUp={() => setIsResizing(false)}
        onMouseLeave={() => setIsResizing(false)}
      >
        {/* Resizable sidebar (percentage of screen width) */}
        <div
          className="h-full shrink-0 overflow-hidden flex flex-col bg-sidebar text-sidebar-foreground border-r border-border"
          style={{ width: `${sidebarWidth}%` }}
        >
          <SidebarHeader className="px-2 flex items-center gap-2 shrink-0">
            <span className="font-semibold text-sidebar-foreground">Chapters</span>
            <Button
              type="button"
              variant="default"
              size="icon"
              onClick={handleChooseFolder}
              className="w-8 h-8"
              title="Choose project folder"
            >
              <FolderOpen className="w-3 h-3" />
            </Button>
          </SidebarHeader>

          <SidebarContent className="flex-1 min-h-0 shrink-0">
            <ScrollArea className="h-full p-2 space-y-1">
              <SidebarMenu>
                {tree.map((item) => (
                  <TreeItemNode
                    key={item.path}
                    item={item}
                    expanded={expanded}
                    onToggleFolder={onToggleFolder}
                    onSelectChapter={handleChapterChange}
                  />
                ))}
              </SidebarMenu>
            </ScrollArea>
          </SidebarContent>

          <SidebarFooter className="p-3 shrink-0">
            <div className="flex gap-1">
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={handleImportFolder}
                className="flex-1 text-xs"
                title="Import all files from a folder into this project"
              >
                <Upload className="w-3 h-3 mr-1" /> Import
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={handleExportFolder}
                className="flex-1 text-xs"
                title="Files are saved directly to the project folder by autosave"
              >
                <Save className="w-3 h-3 mr-1" /> Export
              </Button>
            </div>
            {recentProjects.length > 0 && (
              <div className="mt-3">
                <h3 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                  Recent projects
                </h3>
                <div className="space-y-1">
                  {recentProjects.map((project) => {
                    const isCurrent = currentProject === project;
                    return (
                      <Button
                        type="button"
                        key={project}
                        variant={isCurrent ? "default" : "outline"}
                        size="sm"
                        onClick={() => handleSetProject(project)}
                        className={cn(
                          "w-full justify-start text-xs px-2 truncate",
                          isCurrent
                            ? "bg-primary text-primary-foreground"
                            : "hover:bg-accent hover:text-accent-foreground"
                        )}
                      >
                        {project}
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}
          </SidebarFooter>
        </div>

        {/* Drag resize handle */}
        <div
          className="w-1 cursor-ew-resize bg-border hover:bg-primary/50 shrink-0"
          onMouseDown={() => setIsResizing(true)}
        />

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
  );
}

export default App;
