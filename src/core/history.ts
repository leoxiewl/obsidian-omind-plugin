import { cloneDocument, type MindDocument } from "./model";

export class DocumentHistory {
  private undoStack: MindDocument[] = [];
  private redoStack: MindDocument[] = [];

  constructor(private readonly limit = 100) {}

  checkpoint(document: MindDocument): void {
    this.undoStack.push(cloneDocument(document));
    if (this.undoStack.length > this.limit) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  undo(current: MindDocument): MindDocument | null {
    const previous = this.undoStack.pop();
    if (!previous) {
      return null;
    }
    this.redoStack.push(cloneDocument(current));
    return previous;
  }

  redo(current: MindDocument): MindDocument | null {
    const next = this.redoStack.pop();
    if (!next) {
      return null;
    }
    this.undoStack.push(cloneDocument(current));
    return next;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
}
