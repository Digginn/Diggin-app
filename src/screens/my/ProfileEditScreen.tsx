import { Image as ExpoImage } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { cssInterop } from "nativewind";
import { useState } from "react";
import {
  ActionSheetIOS,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { splitGraphemes } from "unicode-segmenter/grapheme";

import { AVATAR_UNREADABLE_ERROR } from "@/api/avatar";
import { IconProfileCamera, ImageProfilePlaceholder } from "@/assets/images/my";
import { AppBar } from "@/components/app-bar";
import { AuthProviderIcon, type AuthProvider } from "@/components/AuthProviderIcon";
import { Button } from "@/components/Button";
import { HelperText, TextField } from "@/components/Field";
import { useToast } from "@/hooks/useToast";
import { textLength } from "@/utils/text";

import { PROFILE_MESSAGES } from "./constants/profileMessages";
import {
  MAX_NICKNAME_LENGTH,
  NICKNAME_TOO_SHORT_MESSAGE,
  validateNickname,
} from "./utils/validateNickname";
import { validateProfileImage } from "./utils/validateProfileImage";

const Image = cssInterop(ExpoImage, { className: "style" });

type ProfileEditScreenProps = {
  authProvider?: AuthProvider;
  currentNickname?: string;
  avatarUrl?: string;
  /** 서버 검사에 걸리면 입력칸 아래에 보여줄 문구를 돌려준다. */
  onSaveNickname?: (nickname: string) => Promise<string | void>;
  onSavePhoto?: (uri: string) => Promise<void>;
};

const AUTH_PROVIDER_LABELS = { kakao: "카카오", google: "Google", apple: "Apple" } as const;

export function ProfileEditScreen({
  authProvider,
  currentNickname,
  avatarUrl,
  onSaveNickname,
  onSavePhoto,
}: ProfileEditScreenProps = {}) {
  const showToast = useToast();
  const insets = useSafeAreaInsets();
  const [nickname, setNickname] = useState("");
  const [profileImageUri, setProfileImageUri] = useState<string>();
  // 저장 뒤에도 화면에 남으므로(MSG-MY-002) 방금 저장한 값을 보여 준다. 진입 때 받은 프로필은 갱신되지 않는다.
  const [savedNickname, setSavedNickname] = useState<string>();
  const [savedAvatarUri, setSavedAvatarUri] = useState<string>();
  const [helperStatus, setHelperStatus] = useState<"default" | "error">("default");
  // MY-002 오류 문구가 보이는 동안 저장을 막고, 닉네임을 고치면 다시 연다.
  const isNicknameError = helperStatus === "error";
  const [helperMessage, setHelperMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  // MY-02 1자는 테두리·카운터를 빨갛게 하고 MSG-MY-001 문구를 보이며 저장을 막는다(BUG-076).
  const isNicknameTooShort = textLength(nickname) === 1;
  const isSaveDisabled =
    isSaving || isNicknameError || isNicknameTooShort || (!nickname && !profileImageUri);

  const handlePickImage = async (source: "camera" | "library") => {
    try {
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          Alert.alert("카메라 권한 필요", "사진을 찍으려면 설정에서 카메라 접근을 허용해 주세요.");
          return;
        }
      }

      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 1,
      };
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);

      const asset = result.canceled ? undefined : result.assets[0];
      if (!asset) return;
      // MY-003 쓸 수 없는 사진이면 기존 사진을 그대로 둔다.
      const imageError = validateProfileImage(asset);
      if (imageError) {
        showToast(imageError, "error");
        return;
      }
      setProfileImageUri(asset.uri);
    } catch {
      showToast(PROFILE_MESSAGES.photoUnreadable, "error");
    }
  };

  const handlePhotoMenu = () => {
    Keyboard.dismiss();
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: ["사진찍기", "앨범에서 선택", "취소"], cancelButtonIndex: 2 },
        (index) => {
          if (index === 0) return handlePickImage("camera");
          if (index === 1) return handlePickImage("library");
        },
      );
      return;
    }
    Alert.alert(
      "프로필 사진 변경",
      undefined,
      [
        { text: "취소", style: "cancel" },
        { text: "사진찍기", onPress: () => handlePickImage("camera") },
        { text: "앨범에서 선택", onPress: () => handlePickImage("library") },
      ],
      { cancelable: true },
    );
  };

  const handleSave = async () => {
    Keyboard.dismiss();
    if (isSaveDisabled) return;

    const errorMessage = validateNickname(nickname);
    if (errorMessage) {
      setHelperStatus("error");
      setHelperMessage(errorMessage);
      return;
    }

    if ((nickname && !onSaveNickname) || (profileImageUri && !onSavePhoto)) {
      showToast("저장 기능은 준비 중입니다.");
      return;
    }

    setIsSaving(true);
    // 닉네임은 서버 검사에 걸릴 수 있어 사진보다 먼저 저장한다.
    let failureMessage: string = PROFILE_MESSAGES.nicknameFailure;
    try {
      if (nickname) {
        const nicknameError = await onSaveNickname?.(nickname);
        if (nicknameError) {
          setHelperStatus("error");
          setHelperMessage(nicknameError);
          return;
        }
      }
      failureMessage = PROFILE_MESSAGES.photoFailure;
      if (profileImageUri) await onSavePhoto?.(profileImageUri);
      // Figma MSG-MY-002: 프로필 수정 화면에 머물고 입력을 비워 새 닉네임을 안내 문구로 보여 준다(BUG-175).
      if (nickname) setSavedNickname(nickname);
      if (profileImageUri) setSavedAvatarUri(profileImageUri);
      // 저장하는 사이 새로 고친 값은 남기고, 이번에 보낸 값만 비운다.
      setNickname((current) => (current === nickname ? "" : current));
      setProfileImageUri((current) => (current === profileImageUri ? undefined : current));
      showToast(
        nickname ? PROFILE_MESSAGES.nicknameSuccess : PROFILE_MESSAGES.photoSuccess,
        "success",
      );
    } catch (error) {
      const isUnreadable =
        typeof error === "object" &&
        error !== null &&
        "message" in error &&
        error.message === AVATAR_UNREADABLE_ERROR;
      showToast(isUnreadable ? PROFILE_MESSAGES.photoUnreadable : failureMessage, "error");
    } finally {
      setIsSaving(false);
    }
  };

  const ScreenContainer = Platform.OS === "android" ? KeyboardAvoidingView : View;
  return (
    <ScreenContainer
      behavior={Platform.OS === "android" ? "height" : undefined}
      style={{ flex: 1 }}
      className="bg-gray-50"
    >
      <AppBar title="프로필 수정" />
      <ScrollView
        className="flex-1"
        contentContainerClassName="px-margin pb-24 pt-[29px]"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View className="items-center">
          <Pressable
            accessibilityLabel="프로필 사진 변경"
            accessibilityRole="button"
            className="relative h-[93px] w-[93px]"
            hitSlop={12}
            onPress={handlePhotoMenu}
          >
            <Image
              source={
                profileImageUri || savedAvatarUri || avatarUrl
                  ? { uri: profileImageUri ?? savedAvatarUri ?? avatarUrl }
                  : ImageProfilePlaceholder
              }
              contentFit="cover"
              className="h-full w-full rounded-[4px]"
              onError={() => {
                if (!profileImageUri) return;
                setProfileImageUri(undefined);
                showToast(PROFILE_MESSAGES.photoUnreadable, "error");
              }}
            />
            {/* Figma 외곽선은 안쪽 1.5px이라 사진을 줄이지 않고 위에 겹친다(BUG-114). */}
            <View
              pointerEvents="none"
              className="absolute inset-0 rounded-[4px] border-[1.5px] border-gray-300"
            />
            <View pointerEvents="none" className="absolute left-[72px] top-[73px] h-6 w-6">
              <View pointerEvents="none" className="absolute -left-5 -top-4">
                <IconProfileCamera />
              </View>
            </View>
          </Pressable>
        </View>

        <View className="mt-6">
          <View className="justify-center">
            <TextField
              accessibilityLabel="닉네임"
              inputClassName="pr-12"
              isError={isNicknameError || isNicknameTooShort}
              onChangeText={(value) => {
                setNickname(
                  Array.from(splitGraphemes(value)).slice(0, MAX_NICKNAME_LENGTH).join(""),
                );
                setHelperStatus("default");
                setHelperMessage("");
              }}
              onSubmitEditing={handleSave}
              placeholder={savedNickname ?? currentNickname ?? ""}
              returnKeyType="done"
              value={nickname}
            />
            {/* AUTH-08 입력칸 오른쪽 글자 수 */}
            <Text
              pointerEvents="none"
              className={`absolute right-4 font-note ${isNicknameTooShort ? "text-semantic-error" : "text-gray-600"}`}
            >
              {textLength(nickname)}/{MAX_NICKNAME_LENGTH}
            </Text>
          </View>
          <HelperText
            className="mt-2.5 h-5"
            message={helperMessage || (isNicknameTooShort ? NICKNAME_TOO_SHORT_MESSAGE : "")}
            status={isNicknameTooShort ? "error" : helperStatus}
          />
        </View>

        <View className="mt-5 h-12 flex-row items-center justify-between border-b border-gray-300">
          <Text className="text-gray-800 font-label-14">가입 수단</Text>
          {authProvider && (
            <View className="flex-row items-center gap-1">
              <AuthProviderIcon provider={authProvider} />
              <Text className="text-gray-600 font-b3">
                {AUTH_PROVIDER_LABELS[authProvider]} 간편 인증
              </Text>
            </View>
          )}
        </View>
      </ScrollView>

      <View className="absolute left-6 right-6" style={{ bottom: insets.bottom + 10 }}>
        <Button size="large" isDisabled={isSaveDisabled} onPress={handleSave}>
          저장하기
        </Button>
      </View>
    </ScreenContainer>
  );
}
