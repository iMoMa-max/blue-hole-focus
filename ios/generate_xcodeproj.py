#!/usr/bin/env python3
"""Generate a clean, deterministic Xcode project for BlueHoleAquarium (iPadOS & iOS)."""
from pathlib import Path
import sys

def write_xcodeproj(ios_dir: Path) -> None:
    proj_dir = ios_dir / 'BlueHoleAquarium.xcodeproj'
    proj_dir.mkdir(parents=True, exist_ok=True)
    pbxproj = proj_dir / 'project.pbxproj'

    # Deterministic 24-hex-char Xcode object IDs
    content = """// !$*UTF8*$!
{
	archiveVersion = 1;
	classes = {
	};
	objectVersion = 56;
	objects = {

/* Begin PBXBuildFile section */
		AA0000010000000000000001 /* AppDelegate.swift in Sources */ = {isa = PBXBuildFile; fileRef = BB0000010000000000000001 /* AppDelegate.swift */; };
		AA0000020000000000000002 /* ViewController.swift in Sources */ = {isa = PBXBuildFile; fileRef = BB0000020000000000000002 /* ViewController.swift */; };
		AA0000030000000000000003 /* LocalHTTPServer.swift in Sources */ = {isa = PBXBuildFile; fileRef = BB0000030000000000000003 /* LocalHTTPServer.swift */; };
		AA0000040000000000000004 /* NativeAudioCapture.swift in Sources */ = {isa = PBXBuildFile; fileRef = BB0000040000000000000004 /* NativeAudioCapture.swift */; };
		AA0000050000000000000005 /* Assets.xcassets in Resources */ = {isa = PBXBuildFile; fileRef = BB0000050000000000000005 /* Assets.xcassets */; };
		AA0000060000000000000006 /* Web in Resources */ = {isa = PBXBuildFile; fileRef = BB0000060000000000000006 /* Web */; };
/* End PBXBuildFile section */

/* Begin PBXFileReference section */
		BB0000010000000000000001 /* AppDelegate.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = AppDelegate.swift; sourceTree = "<group>"; };
		BB0000020000000000000002 /* ViewController.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = ViewController.swift; sourceTree = "<group>"; };
		BB0000030000000000000003 /* LocalHTTPServer.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = LocalHTTPServer.swift; sourceTree = "<group>"; };
		BB0000040000000000000004 /* NativeAudioCapture.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = NativeAudioCapture.swift; sourceTree = "<group>"; };
		BB0000050000000000000005 /* Assets.xcassets */ = {isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>"; };
		BB0000060000000000000006 /* Web */ = {isa = PBXFileReference; lastKnownFileType = folder; path = Web; sourceTree = "<group>"; };
		BB0000070000000000000007 /* Info.plist */ = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>"; };
		BB0000080000000000000008 /* BlueHoleAquarium.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = BlueHoleAquarium.app; sourceTree = BUILT_PRODUCTS_DIR; };
/* End PBXFileReference section */

/* Begin PBXFrameworksBuildPhase section */
		CC0000010000000000000001 /* Frameworks */ = {
			isa = PBXFrameworksBuildPhase;
			buildActionMask = 2147483647;
			files = (
			);
			runOnlyForDeploymentPostprocessing = 0;
		};
/* End PBXFrameworksBuildPhase section */

/* Begin PBXGroup section */
		DD0000010000000000000001 = {
			isa = PBXGroup;
			children = (
				DD0000020000000000000002 /* Sources */,
				BB0000050000000000000005 /* Assets.xcassets */,
				BB0000060000000000000006 /* Web */,
				BB0000070000000000000007 /* Info.plist */,
				DD0000030000000000000003 /* Products */,
			);
			sourceTree = "<group>";
		};
		DD0000020000000000000002 /* Sources */ = {
			isa = PBXGroup;
			children = (
				BB0000010000000000000001 /* AppDelegate.swift */,
				BB0000020000000000000002 /* ViewController.swift */,
				BB0000030000000000000003 /* LocalHTTPServer.swift */,
				BB0000040000000000000004 /* NativeAudioCapture.swift */,
			);
			path = Sources;
			sourceTree = "<group>";
		};
		DD0000030000000000000003 /* Products */ = {
			isa = PBXGroup;
			children = (
				BB0000080000000000000008 /* BlueHoleAquarium.app */,
			);
			name = Products;
			sourceTree = "<group>";
		};
/* End PBXGroup section */

/* Begin PBXNativeTarget section */
		EE0000010000000000000001 /* BlueHoleAquarium */ = {
			isa = PBXNativeTarget;
			buildConfigurationList = FF0000020000000000000002 /* Build configuration list for PBXNativeTarget "BlueHoleAquarium" */;
			buildPhases = (
				CC0000020000000000000002 /* Sources */,
				CC0000010000000000000001 /* Frameworks */,
				CC0000030000000000000003 /* Resources */,
			);
			buildRules = (
			);
			dependencies = (
			);
			name = BlueHoleAquarium;
			productName = BlueHoleAquarium;
			productReference = BB0000080000000000000008 /* BlueHoleAquarium.app */;
			productType = "com.apple.product-type.application";
		};
/* End PBXNativeTarget section */

/* Begin PBXProject section */
		EE0000020000000000000002 /* Project object */ = {
			isa = PBXProject;
			attributes = {
				BuildIndependentTargetsInParallel = 1;
				LastSwiftUpdateCheck = 1600;
				LastUpgradeCheck = 1600;
				TargetAttributes = {
					EE0000010000000000000001 = {
						CreatedOnToolsVersion = 16.0;
					};
				};
			};
			buildConfigurationList = FF0000010000000000000001 /* Build configuration list for PBXProject "BlueHoleAquarium" */;
			compatibilityVersion = "Xcode 14.0";
			developmentRegion = zh_CN;
			hasScannedForEncodings = 0;
			knownRegions = (
				zh_CN,
				en,
				Base,
			);
			mainGroup = DD0000010000000000000001;
			productRefGroup = DD0000030000000000000003 /* Products */;
			projectDirPath = "";
			projectRoot = "";
			targets = (
				EE0000010000000000000001 /* BlueHoleAquarium */,
			);
		};
/* End PBXProject section */

/* Begin PBXResourcesBuildPhase section */
		CC0000030000000000000003 /* Resources */ = {
			isa = PBXResourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
				AA0000050000000000000005 /* Assets.xcassets in Resources */,
				AA0000060000000000000006 /* Web in Resources */,
			);
			runOnlyForDeploymentPostprocessing = 0;
		};
/* End PBXResourcesBuildPhase section */

/* Begin PBXSourcesBuildPhase section */
		CC0000020000000000000002 /* Sources */ = {
			isa = PBXSourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
				AA0000010000000000000001 /* AppDelegate.swift in Sources */,
				AA0000020000000000000002 /* ViewController.swift in Sources */,
				AA0000030000000000000003 /* LocalHTTPServer.swift in Sources */,
				AA0000040000000000000004 /* NativeAudioCapture.swift in Sources */,
			);
			runOnlyForDeploymentPostprocessing = 0;
		};
/* End PBXSourcesBuildPhase section */

/* Begin XCBuildConfiguration section */
		FF0000030000000000000003 /* Debug */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				ALWAYS_SEARCH_USER_PATHS = NO;
				CLANG_ENABLE_MODULES = YES;
				CLANG_ENABLE_OBJC_ARC = YES;
				COPY_PHASE_STRIP = NO;
				ENABLE_STRICT_OBJC_MSGSEND = YES;
				IPHONEOS_DEPLOYMENT_TARGET = 16.0;
				MTL_FAST_MATH = YES;
				SDKROOT = iphoneos;
				SWIFT_OPTIMIZATION_LEVEL = "-Onone";
				SWIFT_VERSION = 5.0;
			};
			name = Debug;
		};
		FF0000040000000000000004 /* Release */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				ALWAYS_SEARCH_USER_PATHS = NO;
				CLANG_ENABLE_MODULES = YES;
				CLANG_ENABLE_OBJC_ARC = YES;
				COPY_PHASE_STRIP = NO;
				ENABLE_NS_ASSERTIONS = NO;
				ENABLE_STRICT_OBJC_MSGSEND = YES;
				IPHONEOS_DEPLOYMENT_TARGET = 16.0;
				MTL_FAST_MATH = YES;
				SDKROOT = iphoneos;
				SWIFT_COMPILATION_MODE = wholemodule;
				SWIFT_OPTIMIZATION_LEVEL = "-O";
				SWIFT_VERSION = 5.0;
				VALIDATE_PRODUCT = YES;
			};
			name = Release;
		};
		FF0000050000000000000005 /* Debug */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;
				CODE_SIGN_STYLE = Automatic;
				CURRENT_PROJECT_VERSION = 1;
				GENERATE_INFOPLIST_FILE = NO;
				INFOPLIST_FILE = Info.plist;
				IPHONEOS_DEPLOYMENT_TARGET = 16.0;
				LD_RUNPATH_SEARCH_PATHS = (
					"$(inherited)",
					"@executable_path/Frameworks",
				);
				MARKETING_VERSION = 1.0.0;
				PRODUCT_BUNDLE_IDENTIFIER = com.bluehole.aquarium;
				PRODUCT_NAME = "$(TARGET_NAME)";
				SUPPORTED_PLATFORMS = "iphoneos iphonesimulator";
				SUPPORTS_MACCATALYST = NO;
				SWIFT_VERSION = 5.0;
				TARGETED_DEVICE_FAMILY = "1,2";
			};
			name = Debug;
		};
		FF0000060000000000000006 /* Release */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;
				CODE_SIGN_STYLE = Automatic;
				CURRENT_PROJECT_VERSION = 1;
				GENERATE_INFOPLIST_FILE = NO;
				INFOPLIST_FILE = Info.plist;
				IPHONEOS_DEPLOYMENT_TARGET = 16.0;
				LD_RUNPATH_SEARCH_PATHS = (
					"$(inherited)",
					"@executable_path/Frameworks",
				);
				MARKETING_VERSION = 1.0.0;
				PRODUCT_BUNDLE_IDENTIFIER = com.bluehole.aquarium;
				PRODUCT_NAME = "$(TARGET_NAME)";
				SUPPORTED_PLATFORMS = "iphoneos iphonesimulator";
				SUPPORTS_MACCATALYST = NO;
				SWIFT_VERSION = 5.0;
				TARGETED_DEVICE_FAMILY = "1,2";
			};
			name = Release;
		};
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
		FF0000010000000000000001 /* Build configuration list for PBXProject "BlueHoleAquarium" */ = {
			isa = XCConfigurationList;
			buildConfigurations = (
				FF0000030000000000000003 /* Debug */,
				FF0000040000000000000004 /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		};
		FF0000020000000000000002 /* Build configuration list for PBXNativeTarget "BlueHoleAquarium" */ = {
			isa = XCConfigurationList;
			buildConfigurations = (
				FF0000050000000000000005 /* Debug */,
				FF0000060000000000000006 /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		};
/* End XCConfigurationList section */
	};
	rootObject = EE0000020000000000000002 /* Project object */;
}
"""
    pbxproj.write_text(content, encoding='utf-8')
    print(f'Generated {pbxproj}')

if __name__ == '__main__':
    ios_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent
    write_xcodeproj(ios_path)
