import { useContext, createContext } from 'react';

// ----------------------------------------------------------------------

/**
 * How tall the fields under a piece are drawn. A form's fields are roomy; the fields of a filter
 * bar sit beside its search box and take its compact height.
 */
export const FieldSizeContext = createContext<'small' | 'medium'>('medium');

export const useFieldSize = () => useContext(FieldSizeContext);
