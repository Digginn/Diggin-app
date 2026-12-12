import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, Text, View } from "react-native";

import UpdateLogo from "@/assets/images/logo-app-update.svg";
import { colors } from "@/theme";

export function AppUpdateIcon() {
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="size-24"
    >
      <View style={styles.tile}>
        <LinearGradient
          colors={[colors.gray[700], colors.gray[900], colors.gray[900]]}
          locations={[0, 0.55, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.tileGradient}
        />
        <View style={styles.tileHighlight} />
      </View>
      <View style={styles.logo}>
        <UpdateLogo />
      </View>
      <LinearGradient colors={["#FFFFFF24", "#FFFFFF00"]} style={styles.gloss} />
      <View style={styles.badge} className="items-center justify-center border-gray-0">
        <Text className="text-gray-0 font-label-12-semibold" style={styles.badgeText}>
          new
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    position: "absolute",
    left: 14,
    top: 17.12,
    width: 68,
    height: 68,
    borderRadius: 18,
    boxShadow: "0px 7px 12px -3px #1E1E1E3D",
  },
  tileGradient: { ...StyleSheet.absoluteFill, borderRadius: 18 },
  tileHighlight: {
    ...StyleSheet.absoluteFill,
    borderRadius: 18,
    boxShadow: "inset -1.5px -2px 3px #1E1E1E66, inset 1.5px 1.5px 2px #FFFFFF66",
  },
  logo: { position: "absolute", left: 28.3, top: 33 },
  gloss: {
    position: "absolute",
    left: 18,
    top: 20.12,
    width: 60,
    height: 24,
    borderRadius: 14,
  },
  badge: {
    position: "absolute",
    left: 56.14,
    top: 10,
    borderRadius: 32,
    borderWidth: 2.45,
    backgroundColor: "#F84F38",
    paddingHorizontal: 6.12,
    paddingBottom: 2.45,
    boxShadow: "0px 2.44px 3.5px #0000002E",
  },
  badgeText: { includeFontPadding: false },
});
