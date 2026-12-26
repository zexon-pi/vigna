import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import './styles.css';
import './product-polish.css';
import './motion.css';
import { App } from './App';
import { ResetPasswordPage, VerifyEmailPage } from './components/AccountPages';
import { ErrorBoundary } from './components/ErrorBoundary';

const path = window.location.pathname;
const screen =
  path === '/reset-password' ? (
    <ResetPasswordPage />
  ) : path === '/verify-email' ? (
    <VerifyEmailPage />
  ) : (
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );

createRoot(document.getElementById('root')!).render(
  <StrictMode>{screen}</StrictMode>
);
