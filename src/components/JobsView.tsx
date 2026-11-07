import React from 'react';

import { useAuth } from '../context/AuthContext';
import { JobEntryPage } from './JobEntryPage';
import { JobsAdminView } from './JobsAdminView';

/** Καρτέλα «Εργασίες»: καταχώρηση για όλους, και διαχείριση (έργα, ανάθεση, κατανάλωση) για Διαχειριστή. */
export const JobsView: React.FC = () => {
  const { isAdmin } = useAuth();
  return isAdmin ? <JobsAdminView /> : <JobEntryPage />;
};
