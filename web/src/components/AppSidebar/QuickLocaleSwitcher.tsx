import { create } from "@bufbuild/protobuf";
import { FieldMaskSchema } from "@bufbuild/protobuf/wkt";
import { Button, Menu, Tooltip } from "@usememos/ui";
import { GlobeIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { userServiceClient } from "@/connect";
import { useAuth } from "@/contexts/AuthContext";
import useCurrentUser from "@/hooks/useCurrentUser";
import { locales } from "@/i18n";
import { UserSetting_GeneralSettingSchema, UserSettingSchema } from "@/types/proto/api/user_service_pb";
import { getLocaleDisplayName, getLocaleWithFallback, loadLocale, useTranslate } from "@/utils/i18n";

const FEATURED_LOCALES = ["zh-Hans", "zh-Hant", "en", "ja", "ko", "fr", "de", "es", "ru", "pt-BR"] as const;
const FEATURED_SET = new Set<string>(FEATURED_LOCALES);
const OTHER_LOCALES = locales.filter((loc) => !FEATURED_SET.has(loc));

interface QuickLocaleSwitcherProps {
  className?: string;
}

const QuickLocaleSwitcher = ({ className }: QuickLocaleSwitcherProps) => {
  const t = useTranslate();
  const { i18n } = useTranslation();
  const currentUser = useCurrentUser();
  const { userGeneralSetting, refetchSettings } = useAuth();
  const [selectedLocale, setSelectedLocale] = useState<string>();

  const currentLocale = selectedLocale ?? getLocaleWithFallback(i18n.language || userGeneralSetting?.locale);

  const handleSelect = (value: string) => {
    const applied = loadLocale(value);
    setSelectedLocale(applied);
    if (currentUser?.name) {
      void userServiceClient
        .updateUserSetting({
          userSetting: create(UserSettingSchema, {
            name: `${currentUser.name}/settings/GENERAL`,
            value: {
              case: "generalSetting",
              value: create(UserSetting_GeneralSettingSchema, { locale: applied }),
            },
          }),
          updateMask: create(FieldMaskSchema, { paths: ["locale"] }),
        })
        .then(() => refetchSettings())
        .catch(() => {
          // Keep local preference even if offline or request fails.
        });
    }
  };

  return (
    <Menu.Root>
      <Tooltip.Provider>
        <Tooltip.Root>
          <Tooltip.Trigger
            render={
              <Menu.Trigger
                render={<Button variant="ghost" size="sm" icon={<GlobeIcon />} aria-label={t("common.language")} className={className} />}
              />
            }
          />
          <Tooltip.Popup side="bottom">{t("common.language")}</Tooltip.Popup>
        </Tooltip.Root>
      </Tooltip.Provider>
      <Menu.Popup align="end" className="max-h-80 w-48 overflow-y-auto">
        <Menu.RadioGroup value={currentLocale} onValueChange={handleSelect}>
          {FEATURED_LOCALES.map((loc) => (
            <Menu.RadioItem key={loc} value={loc} closeOnClick>
              {getLocaleDisplayName(loc)}
            </Menu.RadioItem>
          ))}
          <Menu.Separator />
          {OTHER_LOCALES.map((loc) => (
            <Menu.RadioItem key={loc} value={loc} closeOnClick>
              {getLocaleDisplayName(loc)}
            </Menu.RadioItem>
          ))}
        </Menu.RadioGroup>
      </Menu.Popup>
    </Menu.Root>
  );
};

export default QuickLocaleSwitcher;
