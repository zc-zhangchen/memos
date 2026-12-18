import { Outlet } from "react-router-dom";
import { OpeningEffect } from "@/components/OpeningEffect";

const MainLayout = () => {
  return (
    <section className="@container flex min-h-full w-full flex-col items-center">
      <OpeningEffect />
      <div className="mx-auto w-full px-4 pb-8 pt-3 sm:px-6 md:pt-6">
        <Outlet />
      </div>
    </section>
  );
};

export default MainLayout;
