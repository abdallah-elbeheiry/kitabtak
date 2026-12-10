import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Sidebar } from "@/components/sidebar";
import {
  SidebarInset,
  SidebarProvider,
} from "@/components/ui/sidebar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";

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

function App() {
  const [tree, setTree] = useState<TreeItem[]>([]);
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [chapterText, setChapterText] = useState("");
  const saveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(25);
  const [isResizing, setIsResizing] = useState(false);
  const [recentProjects, setRecentProjects] = useState<string[]>([]);
  const [currentProject, setCurrentProject] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
            Math.min(Math.max(prev + e.movementX / window.innerWidth * 100, 15), 45)
          );
        }}
        onMouseUp={() => setIsResizing(false)}
      >
        <Sidebar
          width={sidebarWidth}
          tree={tree}
          currentProject={currentProject}
          onSelectChapter={handleChapterChange}
          onSetProject={handleSetProject}
          onChooseFolder={handleChooseFolder}
          recentProjects={recentProjects}
          onImportFolder={handleImportFolder}
          onExportFolder={handleExportFolder}
        />

        <div
          className="w-1 cursor-ew-resize bg-border hover:bg-primary/50"
          onMouseDown={() => setIsResizing(true)}
        />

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
