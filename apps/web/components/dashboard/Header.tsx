'use client';

import MenuButton from '../ui/MenuButton';
import TenantLogo from '../tenant/TenantLogo';

interface HeaderProps {
  userName: string;
  unitId: string;
  menuOpen: boolean;
  menuId: string;
  onMenuClick: () => void;
}

export default function Header({ userName, unitId, menuOpen, menuId, onMenuClick }: HeaderProps) {
  return (
    <header className="flex items-center gap-3 rounded-b-3xl bg-gradient-to-b from-brand-primary to-brand-primaryDark px-4 pt-5 pb-10 shadow-sm">
      <TenantLogo size={48} className="size-12 shrink-0" />

      <div className="flex-1 min-w-0">
        <p className="truncate text-base font-bold leading-tight text-white sm:text-lg">Olá, {userName}</p>
        <p className="mt-1 text-xs leading-tight text-white/85">ID: <strong>{unitId}</strong></p>
      </div>

      <MenuButton open={menuOpen} controlsId={menuId} onClick={onMenuClick} />
    </header>
  );
}
