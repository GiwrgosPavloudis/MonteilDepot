import React from 'react';
import { AuthProvider } from './context/AuthContext';
import { StockProvider } from './context/StockContext';
import { MainContent } from './components/MainContent';

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <StockProvider>
        <MainContent />
      </StockProvider>
    </AuthProvider>
  );
};

export default App;
