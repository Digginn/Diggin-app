import * as DocumentPicker from "expo-document-picker";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import FolderLimitClose from "@/assets/images/icon-notification-banner-close.svg";
import { AppBar } from "@/components/app-bar";
import { Button } from "@/components/Button";
import { ActionModal } from "@/components/modal";
import { useToast } from "@/hooks/useToast";
import { colors } from "@/theme";

import type { CsvImportStage } from "./api/importCsv";
import { CsvImportIllustration } from "./components/CsvImportIllustration";
import { CsvImportLoading } from "./components/CsvImportLoading";
import { CsvImportResultModal } from "./components/CsvImportResultModal";
import type { CsvImportFailure, CsvImportProgress, CsvImportResult } from "./types/csvImport";

const MISSING_PRODUCT_MESSAGE = "파일에서 아이템 정보를 찾을 수 없습니다.";
const IMPORT_ERROR_MESSAGES = {
  "missing-product-info": MISSING_PRODUCT_MESSAGE,
  "file-too-large": "CSV 파일은 5MB 이하만 가져올 수 있습니다.",
  "invalid-encoding": "UTF-8로 저장된 CSV 파일을 선택해 주세요.",
  "login-required": "로그인한 뒤 CSV 파일을 가져와 주세요.",
};
// Figma: 화면 812 - 버튼 top 720 - 버튼 높이 48.
const MIN_BUTTON_BOTTOM_SPACING = 44;

type CsvImportScreenProps = {
  onSelectCsv?: (
    file: DocumentPicker.DocumentPickerAsset,
    onProgress: (progress: CsvImportProgress) => void,
    confirmFolderLimit: () => Promise<boolean>,
    onStage: (stage: CsvImportStage) => void,
  ) => void | Promise<CsvImportResult | CsvImportFailure | null | void>;
  progress?: CsvImportProgress;
  result?: CsvImportResult;
  error?: CsvImportFailure["error"];
  onDismissResult?: () => void;
  onBack?: () => void;
};

export function CsvImportScreen({
  onSelectCsv,
  progress: suppliedProgress,
  result: suppliedResult,
  error,
  onDismissResult,
  onBack,
}: CsvImportScreenProps = {}) {
  const insets = useSafeAreaInsets();
  const showToast = useToast();
  const window = useWindowDimensions();
  const [size, setSize] = useState({ width: window.width, height: window.height });
  const [isSelecting, setIsSelecting] = useState(false);
  const isSelectingRef = useRef(false);
  const isMounted = useRef(true);
  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState<CsvImportProgress>();
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [isExcludedListOpen, setIsExcludedListOpen] = useState(false);
  const [isFolderLimitNoticeVisible, setIsFolderLimitNoticeVisible] = useState(false);
  // 배너 X는 안내만 닫고 검증한 파일로 이어서 불러올 수 있는 상태는 남긴다(BUG-172).
  const [isFolderLimitBannerVisible, setIsFolderLimitBannerVisible] = useState(false);
  const [isImageNoticeVisible, setIsImageNoticeVisible] = useState(false);
  const isImageNoticeOpen = useRef(false);
  const isPickerPending = useRef(false);
  const folderLimitResolver = useRef<((confirmed: boolean) => void) | null>(null);
  const activeResult = suppliedResult ?? result;
  const isLoading = isImporting || suppliedProgress !== undefined;
  const handleLoadingBack = () =>
    Alert.alert("불러오는 중", "불러오기가 완료될 때까지 기다려 주세요.");

  useEffect(() => {
    if (error) showToast(IMPORT_ERROR_MESSAGES[error], "error");
  }, [error, showToast]);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      isPickerPending.current = false;
      folderLimitResolver.current?.(false);
      folderLimitResolver.current = null;
    };
  }, []);
  useEffect(() => {
    if (!isLoading && !isFolderLimitNoticeVisible) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (isFolderLimitNoticeVisible) answerFolderLimit(false);
      else (onBack ?? handleLoadingBack)();
      return true;
    });
    return () => subscription.remove();
  }, [isLoading, isFolderLimitNoticeVisible, onBack]);

  function answerFolderLimit(confirmed: boolean) {
    const resolve = folderLimitResolver.current;
    if (!resolve) return;
    folderLimitResolver.current = null;
    setIsFolderLimitNoticeVisible(false);
    if (confirmed) setIsImporting(true);
    resolve(confirmed);
  }

  const handleConfirm = () => {
    setResult(null);
    setIsExcludedListOpen(false);
    onDismissResult?.();
  };

  const handleSelectCsv = async () => {
    if (!isMounted.current || isSelectingRef.current) return;
    isSelectingRef.current = true;
    setIsSelecting(true);
    let stage: "pick" | CsvImportStage = "pick";
    try {
      // 내보내기 앱마다 CSV MIME이 달라 확장자로 검증합니다.
      const result = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        multiple: false,
        // iOS 선택기는 asCopy로 앱 임시 폴더에 이미 복사한다.
        copyToCacheDirectory: Platform.OS !== "ios",
      });
      if (result.canceled || !isMounted.current) return;
      const file = result.assets[0];
      if (!file || !/\.csv$/i.test(file.name)) {
        showToast("CSV 파일만 가져올 수 있습니다.", "error");
        return;
      }
      if (onSelectCsv) {
        setProgress(undefined);
        setIsImporting(true);
        const imported = await onSelectCsv(
          file,
          (value) => {
            if (isMounted.current) setProgress(value);
          },
          () =>
            new Promise<boolean>((resolve) => {
              if (!isMounted.current) return resolve(false);
              folderLimitResolver.current = resolve;
              setIsImporting(false);
              setIsFolderLimitNoticeVisible(true);
              setIsFolderLimitBannerVisible(true);
            }),
          (value) => {
            stage = value;
          },
        );
        if (isMounted.current && imported && typeof imported === "object") {
          if ("error" in imported) showToast(IMPORT_ERROR_MESSAGES[imported.error], "error");
          else setResult(imported);
        }
      } else {
        Alert.alert(
          "CSV 파일 선택",
          `${file.name}\n아이템 불러오기 API는 아직 연결되지 않았습니다.`,
        );
      }
    } catch {
      // 원본 예외에는 파일 경로나 서버 응답이 포함될 수 있어 단계만 기록한다.
      console.warn(`CSV-${stage}`, Platform.OS);
      if (isMounted.current)
        Alert.alert("파일 불러오기 실패", "파일을 불러오지 못했습니다. 다시 시도해 주세요.");
    } finally {
      isSelectingRef.current = false;
      if (isMounted.current) {
        setIsSelecting(false);
        setIsImporting(false);
      }
    }
  };

  const handleImageNoticeDismiss = () => {
    if (!isPickerPending.current) return;
    isPickerPending.current = false;
    return handleSelectCsv();
  };

  const handleImageNoticeConfirm = () => {
    if (!isImageNoticeOpen.current) return;
    isImageNoticeOpen.current = false;
    setIsImageNoticeVisible(false);
    // iOS에서는 안내 모달이 완전히 닫힌 뒤 시스템 파일 선택기를 연다.
    if (Platform.OS === "ios") {
      isPickerPending.current = true;
      return;
    }
    return handleSelectCsv();
  };

  const handleRequestCsv = () => {
    if (isSelectingRef.current || isImageNoticeOpen.current || isPickerPending.current) return;
    isImageNoticeOpen.current = true;
    setIsImageNoticeVisible(true);
  };

  const handleCloseImageNotice = () => {
    isImageNoticeOpen.current = false;
    setIsImageNoticeVisible(false);
  };

  return (
    <View
      className="flex-1 bg-gray-1000"
      onLayout={({ nativeEvent }) => {
        const { width, height } = nativeEvent.layout;
        setSize({ width, height });
      }}
    >
      <StatusBar style="light" />
      {!isLoading && (
        <CsvImportIllustration
          width={size.width}
          height={size.height}
          hasResult={activeResult !== null}
        />
      )}
      <AppBar
        title="불러오기"
        colorScheme="dark"
        onBack={
          isFolderLimitNoticeVisible
            ? () => answerFolderLimit(false)
            : (onBack ?? (isLoading ? handleLoadingBack : undefined))
        }
      />
      {isLoading ? (
        <>
          <View className="flex-1" />
          <CsvImportLoading progress={suppliedProgress ?? progress} />
        </>
      ) : (
        <>
          <ScrollView
            className="flex-1"
            contentContainerClassName={`items-center px-margin ${activeResult ? "pt-[65px]" : "pt-10"}`}
          >
            <View className="items-center gap-6">
              <Text className="text-center text-gray-0 font-h2">
                {"모아둔 취향,\nDiggin에서 이어갑니다"}
              </Text>
              <Text className="text-center text-gray-400 font-label-16-medium">
                {
                  "다른 앱에서 내려받은 위시 아이템\nCSV 파일이 있다면 Diggin으로\n한 번에 불러올 수 있습니다."
                }
              </Text>
            </View>
          </ScrollView>
          <View
            className="gap-[30px] px-margin pt-4"
            style={{ paddingBottom: Math.max(MIN_BUTTON_BOTTOM_SPACING, insets.bottom + 10) }}
          >
            {isFolderLimitNoticeVisible && isFolderLimitBannerVisible && (
              <View accessibilityRole="alert" className="rounded-lg bg-gray-100 py-4 pl-4 pr-10">
                <Text className="text-gray-700 font-b4">
                  {
                    "폴더는 최대 50개까지 만들 수 있습니다.\n초과분은 ALL탭에 개별 아이템으로 저장됩니다."
                  }
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="폴더 한도 안내 닫기"
                  className="absolute -right-1 -top-1 size-12 items-center justify-center"
                  onPress={() => setIsFolderLimitBannerVisible(false)}
                >
                  <FolderLimitClose />
                </Pressable>
              </View>
            )}
            <Button
              variant="secondary"
              size="large"
              bgColor={colors.gray[0]}
              isDisabled={isSelecting && !isFolderLimitNoticeVisible}
              onPress={
                isFolderLimitNoticeVisible ? () => answerFolderLimit(true) : handleRequestCsv
              }
            >
              {isFolderLimitNoticeVisible
                ? "남은 데이터 이어서 불러오기"
                : "CSV 파일로 데이터 불러오기"}
            </Button>
          </View>
        </>
      )}
      <ActionModal
        visible={isImageNoticeVisible}
        title="일부 이미지는 불러오지 못할 수 있습니다."
        description="불러오지 못한 아이템은 기본 이미지로 표시됩니다."
        primaryAction={{ label: "확인", onPress: handleImageNoticeConfirm }}
        isPrimaryDisabled={false}
        scrimOpacity={0.36}
        onRequestClose={handleCloseImageNotice}
        onDismiss={handleImageNoticeDismiss}
      />
      <CsvImportResultModal
        result={activeResult}
        isExcludedListOpen={isExcludedListOpen}
        onShowExcluded={() => setIsExcludedListOpen(true)}
        onCloseExcluded={() => setIsExcludedListOpen(false)}
        onConfirm={handleConfirm}
      />
    </View>
  );
}
