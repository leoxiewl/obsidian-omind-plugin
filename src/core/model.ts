export interface MindNode {
  id: string;
  text: string;
  collapsed: boolean;
  children: MindNode[];
}

export interface MindDocument {
  root: MindNode;
}

export interface NodeLocation {
  node: MindNode;
  parent: MindNode | null;
  index: number;
}

let idCounter = 0;

export function createNode(text = ""): MindNode {
  idCounter += 1;
  return {
    id: `omind-${Date.now().toString(36)}-${idCounter.toString(36)}`,
    text,
    collapsed: false,
    children: [],
  };
}

export function cloneNode(node: MindNode): MindNode {
  return {
    id: node.id,
    text: node.text,
    collapsed: node.collapsed,
    children: node.children.map(cloneNode),
  };
}

export function cloneDocument(document: MindDocument): MindDocument {
  return { root: cloneNode(document.root) };
}

export function findNode(
  root: MindNode,
  id: string,
  parent: MindNode | null = null,
): NodeLocation | null {
  if (root.id === id) {
    return { node: root, parent, index: parent ? parent.children.indexOf(root) : 0 };
  }

  for (const child of root.children) {
    const result = findNode(child, id, root);
    if (result) {
      return result;
    }
  }
  return null;
}

export function containsNode(root: MindNode, id: string): boolean {
  return findNode(root, id) !== null;
}

export function parentOf(root: MindNode, id: string): MindNode | null {
  return findNode(root, id)?.parent ?? null;
}

export function flattenVisible(root: MindNode): MindNode[] {
  const result: MindNode[] = [];
  const visit = (node: MindNode): void => {
    result.push(node);
    if (!node.collapsed) {
      node.children.forEach(visit);
    }
  };
  visit(root);
  return result;
}

export function flattenAll(root: MindNode): MindNode[] {
  const result: MindNode[] = [];
  const visit = (node: MindNode): void => {
    result.push(node);
    node.children.forEach(visit);
  };
  visit(root);
  return result;
}

export function insertSibling(
  root: MindNode,
  targetId: string,
  position: "before" | "after",
  node = createNode(),
): MindNode | null {
  const location = findNode(root, targetId);
  if (!location?.parent) {
    return null;
  }

  const offset = position === "after" ? 1 : 0;
  location.parent.children.splice(location.index + offset, 0, node);
  return node;
}

export function insertChild(
  root: MindNode,
  targetId: string,
  node = createNode(),
): MindNode | null {
  const location = findNode(root, targetId);
  if (!location) {
    return null;
  }
  location.node.collapsed = false;
  location.node.children.push(node);
  return node;
}

export function insertParent(
  root: MindNode,
  targetId: string,
  node = createNode(),
): MindNode | null {
  const location = findNode(root, targetId);
  if (!location?.parent) {
    return null;
  }
  location.parent.children.splice(location.index, 1, node);
  node.children.push(location.node);
  return node;
}

export function deleteNode(root: MindNode, targetId: string): MindNode | null {
  const location = findNode(root, targetId);
  if (!location?.parent) {
    return null;
  }
  return location.parent.children.splice(location.index, 1)[0] ?? null;
}

export function deleteSingleNode(root: MindNode, targetId: string): boolean {
  const location = findNode(root, targetId);
  if (!location?.parent) {
    return false;
  }
  location.parent.children.splice(location.index, 1, ...location.node.children);
  return true;
}

export function moveSibling(root: MindNode, targetId: string, delta: -1 | 1): boolean {
  const location = findNode(root, targetId);
  if (!location?.parent) {
    return false;
  }
  const nextIndex = location.index + delta;
  if (nextIndex < 0 || nextIndex >= location.parent.children.length) {
    return false;
  }
  const [node] = location.parent.children.splice(location.index, 1);
  if (!node) {
    return false;
  }
  location.parent.children.splice(nextIndex, 0, node);
  return true;
}

export function moveAsChild(root: MindNode, sourceId: string, targetId: string): boolean {
  if (sourceId === root.id || sourceId === targetId) {
    return false;
  }
  const source = findNode(root, sourceId);
  const target = findNode(root, targetId);
  if (!source?.parent || !target || containsNode(source.node, targetId)) {
    return false;
  }

  const [node] = source.parent.children.splice(source.index, 1);
  if (!node) {
    return false;
  }
  target.node.children.push(node);
  target.node.collapsed = false;
  return true;
}

export function nodeDepth(root: MindNode, targetId: string, depth = 0): number {
  if (root.id === targetId) {
    return depth;
  }
  for (const child of root.children) {
    const childDepth = nodeDepth(child, targetId, depth + 1);
    if (childDepth >= 0) {
      return childDepth;
    }
  }
  return -1;
}
