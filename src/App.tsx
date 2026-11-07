import React from 'react';
import { AuthProvider } from './context/AuthContext';
import { StockProvider } from './context/StockContext';
import { JobsProvider } from './context/JobsContext';
import { MainContent } from './components/MainContent';

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <StockProvider>
        <JobsProvider>
          <MainContent />
        </JobsProvider>
      </StockProvider>
    </AuthProvider>
  );
};

export default App;
