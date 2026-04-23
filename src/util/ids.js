// src/util/ids.js
// Single responsibility: identifier generation and current-time helpers.

import { v4 as uuidv4 } from 'uuid';

export const newId = () => uuidv4();
export const nowMs = () => Date.now();
