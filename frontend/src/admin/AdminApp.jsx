import Chats from './Chats.jsx';
import Refunds from './Refunds.jsx';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth.jsx';
import Layout from './Layout.jsx';
import Login from './Login.jsx';
import Bookings from './Bookings.jsx';
import Rooms from './Rooms.jsx';
import Users from './Users.jsx';
import Orders from './Orders.jsx';
import MenuAdmin from './MenuAdmin.jsx';
import Today from './Today.jsx';
import { Earnings, Performance, Reports } from './Insights.jsx';

function AdminOnly({ children }) {
  const { user } = useAuth();
  return user?.role === 'admin' ? children : <Navigate to="/admin" replace />;
}

export default function AdminApp() {
  return (
    <AuthProvider>
      <div className="adm">
      <Routes>
        <Route path="/admin/login" element={<Login />} />
        <Route path="/admin" element={<Layout />}>
          <Route index element={<Today />} />
          <Route path="bookings" element={<Bookings />} />
          <Route path="chats" element={<Chats />} />
          <Route path="orders" element={<Orders />} />
          <Route path="menu" element={<AdminOnly><MenuAdmin /></AdminOnly>} />
          <Route path="refunds" element={<AdminOnly><Refunds /></AdminOnly>} />
          <Route path="rooms" element={<AdminOnly><Rooms view="calendar" /></AdminOnly>} />
          <Route path="listings" element={<AdminOnly><Rooms view="listings" /></AdminOnly>} />
          <Route path="earnings" element={<AdminOnly><Earnings /></AdminOnly>} />
          <Route path="performance" element={<AdminOnly><Performance /></AdminOnly>} />
          <Route path="reports" element={<AdminOnly><Reports /></AdminOnly>} />
          <Route path="users" element={<AdminOnly><Users /></AdminOnly>} />
        </Route>
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
      </div>
    </AuthProvider>
  );
}
