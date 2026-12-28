/** Just enough of the DOM for Preact to draw into, and for tests to use it. */
export class TinyNode {
  readonly nodeType: number;
  readonly localName: string;
  readonly ownerDocument: TinyDocument;
  readonly namespaceURI = 'http://www.w3.org/1999/xhtml';
  parentNode: TinyNode | null = null;
  childNodes: TinyNode[] = [];
  data = '';
  readonly style: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly #listeners = new Map<string, (event: object) => void>();

  constructor(ownerDocument: TinyDocument, nodeType: number, localName: string) {
    this.ownerDocument = ownerDocument;
    this.nodeType = nodeType;
    this.localName = localName;
  }

  get firstChild(): TinyNode | null {
    return this.childNodes[0] ?? null;
  }

  get nextSibling(): TinyNode | null {
    const siblings = this.parentNode?.childNodes ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }

  get isConnected(): boolean {
    return this === this.ownerDocument.root || (this.parentNode?.isConnected ?? false);
  }

  get textContent(): string {
    return this.data + this.childNodes.map((child) => child.textContent).join(' ');
  }

  insertBefore(node: TinyNode, before: TinyNode | null): void {
    node.remove();
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(at, 0, node);
    node.parentNode = this;
  }

  remove(): void {
    if (!this.parentNode) return;
    const siblings = this.parentNode.childNodes;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentNode = null;
    if (!this.ownerDocument.activeElement?.isConnected) this.ownerDocument.activeElement = null;
  }

  setAttribute(name: string, value: unknown): void {
    this.attributes.set(name.toLowerCase(), String(value));
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name.toLowerCase());
  }

  get(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type: string, listener: (event: object) => void): void {
    this.#listeners.set(type, listener.bind(this));
  }

  removeEventListener(type: string): void {
    this.#listeners.delete(type);
  }

  getRootNode(): TinyDocument {
    return this.ownerDocument;
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }

  /** Lets an event happen here and in everything around it. */
  fire(type: string, facts: object = {}): void {
    let stopped = false;
    const stop = () => (stopped = true);
    const event = { ...facts, type, target: this, preventDefault() {}, stopPropagation: stop };
    // An event reaches everything that was around it when it began.
    const path: TinyNode[] = [];
    for (let node: TinyNode | null = this; node; node = node.parentNode) path.push(node);
    for (const node of path) {
      if (!stopped) node.#listeners.get(type)?.(Object.assign(event, { currentTarget: node }));
    }
  }

  /** Types into a field or chooses an option. */
  enter(value: string): void {
    Object.assign(this, { value });
    this.fire(this.localName === 'select' ? 'change' : 'input');
  }

  all(wanted: (node: TinyNode) => boolean = () => true): TinyNode[] {
    const below = this.childNodes.flatMap((child) => child.all(wanted));
    return wanted(this) ? [this, ...below] : below;
  }

  hiddenFromUser(): boolean {
    return this.attributes.has('hidden') || (this.parentNode?.hiddenFromUser() ?? false);
  }
}

export class TinyDocument {
  activeElement: TinyNode | null = null;
  readonly root = new TinyNode(this, 1, 'div');

  createElementNS(_namespace: string, name: string): TinyNode {
    return new TinyNode(this, 1, name);
  }

  createTextNode(data: string): TinyNode {
    const node = new TinyNode(this, 3, '#text');
    node.data = data;
    return node;
  }
}
