/**
 * Binary Min-Heap Priority Queue
 *
 * Complexity:
 *   push(item): O(log n)
 *   pop():      O(log n)
 *   peek():     O(1)
 *   size:       O(1)
 *
 * Tracks operational counters (pushes, pops, comparisons, maxSize)
 * to support empirical benchmarking between Dijkstra, A*, and Multi-Criteria search.
 */
export class MinHeap {
  /**
   * @param {(a: any, b: any) => number} compareFn Returns < 0 if a has higher priority than b.
   */
  constructor(compareFn = (a, b) => a - b) {
    this._heap = [];
    this._compare = compareFn;
    this.pushes = 0;
    this.pops = 0;
    this.comparisons = 0;
    this.maxSize = 0;
  }

  get size() {
    return this._heap.length;
  }

  isEmpty() {
    return this._heap.length === 0;
  }

  peek() {
    return this._heap.length > 0 ? this._heap[0] : undefined;
  }

  push(value) {
    this._heap.push(value);
    this.pushes += 1;
    if (this._heap.length > this.maxSize) {
      this.maxSize = this._heap.length;
    }
    this._siftUp(this._heap.length - 1);
  }

  pop() {
    if (this._heap.length === 0) return undefined;
    this.pops += 1;
    const min = this._heap[0];
    const last = this._heap.pop();
    if (this._heap.length > 0) {
      this._heap[0] = last;
      this._siftDown(0);
    }
    return min;
  }

  _siftUp(index) {
    const heap = this._heap;
    const cmp = this._compare;
    let i = index;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      this.comparisons += 1;
      if (cmp(heap[i], heap[parent]) < 0) {
        const tmp = heap[i];
        heap[i] = heap[parent];
        heap[parent] = tmp;
        i = parent;
      } else {
        break;
      }
    }
  }

  _siftDown(index) {
    const heap = this._heap;
    const cmp = this._compare;
    const length = heap.length;
    let i = index;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;

      if (left < length) {
        this.comparisons += 1;
        if (cmp(heap[left], heap[smallest]) < 0) {
          smallest = left;
        }
      }
      if (right < length) {
        this.comparisons += 1;
        if (cmp(heap[right], heap[smallest]) < 0) {
          smallest = right;
        }
      }
      if (smallest !== i) {
        const tmp = heap[i];
        heap[i] = heap[smallest];
        heap[smallest] = tmp;
        i = smallest;
      } else {
        break;
      }
    }
  }
}
