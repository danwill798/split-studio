import { EventEmitter } from 'events';

export interface ProjectUpdatedEvent {
  type: 'project-updated';
  projectName: string;
  source: 'mcp' | 'api';
  summary?: string;
  ts: number;
}

const bus = new EventEmitter();
bus.setMaxListeners(50);

/** 广播工程数据变更（供正在打开的前端界面实时热刷新，避免与 MCP 修改冲突） */
export function emitProjectUpdated(
  projectName: string,
  source: 'mcp' | 'api',
  summary?: string
): void {
  const payload: ProjectUpdatedEvent = {
    type: 'project-updated',
    projectName,
    source,
    summary,
    ts: Date.now(),
  };
  bus.emit('project-updated', payload);
}

export function onProjectUpdated(listener: (ev: ProjectUpdatedEvent) => void): () => void {
  bus.on('project-updated', listener);
  return () => {
    bus.off('project-updated', listener);
  };
}
