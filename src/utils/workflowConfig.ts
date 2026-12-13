/**
 * How new work is routed. Work goes straight to the employee ('direct_employee').
 * The switch to route it through department heads was removed: it was saved only in the
 * browser where it was clicked, so it never changed anyone else's screen.
 */
export type HierarchyMode = 'direct_employee' | 'hod_hierarchical';

export const getHierarchyMode = (): HierarchyMode => 'direct_employee';

export const isDirectEmployeeMode = (): boolean => getHierarchyMode() === 'direct_employee';

/** Nothing changes the mode now, so there is nothing to listen for */
export const subscribeHierarchyMode = (_callback: (mode: HierarchyMode) => void): (() => void) => () => {};
