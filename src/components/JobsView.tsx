import React from 'react';

import { JobEntryPage } from './JobEntryPage';

/** Καρτέλα «Εργασίες»: η καταχώρηση, ίδια για όλους τους ρόλους. Η διαχείριση ανοίγει από το μενού χρήστη. */
export const JobsView: React.FC<{ onNewItem?: () => void }> = ({ onNewItem }) => <JobEntryPage onNewItem={onNewItem} />;
