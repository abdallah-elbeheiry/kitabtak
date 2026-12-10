import { useState } from "react";
import { ChevronDown, ChevronRight, FolderOpen, Save, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

type TreeItem = {
  name: string;
  path: string;
  kind: "file" | "folder";
  children?: TreeItem[];
};

type SidebarProps = {
  width: number;
  tree: TreeItem[];
  currentProject: string | null;
  onSelectChapter: (path: string) => void;
  onSetProject: (path: string) => void;
  onChooseFolder: () => void;
  recentProjects: string[];
  onImportFolder: () => void;
  onExportFolder: () => void;
};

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

export function Sidebar({
  width,
  tree,
  currentProject,
  onSelectChapter,
  onSetProject,
  onChooseFolder,
  recentProjects,
  onImportFolder,
  onExportFolder,
}: SidebarProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const onToggleFolder = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <div
      className={cn(
        "h-full border-r border-border bg-background flex flex-col overflow-hidden shrink-0",
        `w-[${width}px] flex-[0_0_${width}px]`
      )}
    >
      <div className="p-3 border-b border-border flex items-center gap-2">
        <h2 className="text-sm font-semibold">Chapters</h2>
        <Button
          type="button"
          variant="default"
          size="icon"
          onClick={onChooseFolder}
          className="w-8 h-8"
          title="Choose project folder"
        >
          <FolderOpen className="w-3 h-3" />
        </Button>
      </div>
      <ScrollArea className="flex-1 p-2 space-y-1">
        <SidebarMenu>
          {tree.map((item) => (
            <TreeItemNode
              key={item.path}
              item={item}
              expanded={expanded}
              onToggleFolder={onToggleFolder}
              onSelectChapter={onSelectChapter}
            />
          ))}
        </SidebarMenu>
      </ScrollArea>
      <Separator className="my-3" />
      <div className="p-3">
        <div className="flex gap-1">
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={onImportFolder}
            className="flex-1 text-xs"
            title="Import all files from a folder into this project"
          >
            <Upload className="w-3 h-3 mr-1" /> Import
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={onExportFolder}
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
                    onClick={() => onSetProject(project)}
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
      </div>
    </div>
  );
}
