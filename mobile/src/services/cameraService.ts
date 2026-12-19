import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system';
import * as ReactNative from 'react-native';
import { Alert, Linking, Platform } from 'react-native';

export interface PhotoResult {
  uri: string;
  width: number;
  height: number;
  base64?: string | null;
}

function showPermissionSettingsAlert(title: string, message: string) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Open Settings',
      onPress: () => {
        Linking.openSettings().catch(() => {});
      },
    },
  ]);
}

export const CameraService = {
  
  async requestCameraPermission(): Promise<boolean> {
    try {
      const camPerm = await ImagePicker.requestCameraPermissionsAsync();
      if (camPerm.status !== 'granted') {
        if (!camPerm.canAskAgain) {
          showPermissionSettingsAlert(
            'Camera Permission Blocked',
            'Camera permission was denied. Please tap "Open Settings" → Permissions → Camera → Allow.',
          );
        } else {
          Alert.alert(
            'Camera Permission Required',
            'Please allow Camera access when prompted so you can capture your live photo.',
          );
        }
        return false;
      }

      // expo-image-picker on Android < 13 (API < 33) requires WRITE_EXTERNAL_STORAGE in addition to CAMERA
      const PermissionsAndroid = (ReactNative as any).PermissionsAndroid;
      if (Platform.OS === 'android' && Number(Platform.Version) < 33 && PermissionsAndroid) {
        const storageResult = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
          {
            title: 'Storage Permission Required',
            message: 'AHTRI FFA needs storage permission on this Android version to save your captured camera photo.',
            buttonPositive: 'Allow',
            buttonNegative: 'Cancel',
          },
        );
        if (storageResult !== PermissionsAndroid.RESULTS.GRANTED) {
          if (storageResult === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
            showPermissionSettingsAlert(
              'Storage Permission Blocked',
              'Storage permission is required on Android 12 and below to open the camera. Please tap "Open Settings" → Permissions → Files and media / Storage → Allow.',
            );
          } else {
            Alert.alert(
              'Storage Permission Required',
              'Please allow Storage access so the camera can save your verification photo.',
            );
          }
          return false;
        }
      }

      return true;
    } catch (error: any) {
      console.warn('Camera permission request error:', error);
      Alert.alert('Permission Error', error?.message || 'Unable to request camera permission.');
      return false;
    }
  },

  
  async captureLivePhoto(options?: {
    allowsEditing?: boolean;
    aspect?: [number, number];
    quality?: number;
    facingMode?: 'user' | 'environment';
  }): Promise<PhotoResult | null> {
    
    if (Platform.OS === 'web' && typeof document !== 'undefined' && typeof window !== 'undefined') {
      return new Promise<PhotoResult | null>((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.capture = options?.facingMode === 'environment' ? 'environment' : 'user';
        input.style.display = 'none';
        document.body.appendChild(input);

        let settled = false;
        let focusTimer: ReturnType<typeof setTimeout> | null = null;
        const cleanup = () => {
          if (focusTimer) {
            clearTimeout(focusTimer);
            focusTimer = null;
          }
          window.removeEventListener('focus', onWindowFocus);
          input.removeEventListener('cancel', onCancel);
          if (input.parentNode) {
            try {
              input.parentNode.removeChild(input);
            } catch {
              // Ignored
            }
          }
        };
        const settle = (value: PhotoResult | null) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(value);
        };
        const onCancel = () => settle(null);
        const onWindowFocus = () => {
          focusTimer = setTimeout(() => {
            if (!input.files || input.files.length === 0) {
              settle(null);
            }
          }, 1200);
        };

        input.onchange = (e: any) => {
          const file = e.target.files?.[0];
          if (!file) {
            settle(null);
            return;
          }
          const reader = new FileReader();
          reader.onload = (event: any) => {
            const dataUrl = event.target.result as string;
            
            try {
              const img = document.createElement('img');
              img.onload = () => {
                const MAX_DIM = 360;
                let width = img.width || 360;
                let height = img.height || 360;
                if (width > height) {
                  if (width > MAX_DIM) {
                    height = Math.round((height * MAX_DIM) / width);
                    width = MAX_DIM;
                  }
                } else {
                  if (height > MAX_DIM) {
                    width = Math.round((width * MAX_DIM) / height);
                    height = MAX_DIM;
                  }
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  ctx.drawImage(img, 0, 0, width, height);
                  const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.5);
                  settle({
                    uri: compressedDataUrl,
                    width,
                    height,
                    base64: compressedDataUrl.split(',')[1] || null,
                  });
                  return;
                }
                settle({
                  uri: dataUrl,
                  width: 360,
                  height: 360,
                  base64: dataUrl.split(',')[1] || null,
                });
              };
              img.onerror = () => {
                settle({
                  uri: dataUrl,
                  width: 360,
                  height: 360,
                  base64: dataUrl.split(',')[1] || null,
                });
              };
              img.src = dataUrl;
            } catch {
              settle({
                uri: dataUrl,
                width: 360,
                height: 360,
                base64: dataUrl.split(',')[1] || null,
              });
            }
          };
          reader.onerror = () => settle(null);
          reader.readAsDataURL(file);
        };

        input.addEventListener('cancel', onCancel, { once: true });
        window.addEventListener('focus', onWindowFocus, { once: true });

        try {
          input.click();
        } catch {
          settle(null);
        }
      });
    }

    
    const hasPermission = await this.requestCameraPermission();
    if (!hasPermission) {
      return null;
    }

    try {
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: options?.allowsEditing ?? false,
        aspect: options?.aspect ?? [4, 4],
        quality: options?.quality ?? 0.3, // Native client-side JPEG compression (~20KB-40KB)
        base64: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return null;
      }

      return await this.processPickedAsset(result.assets[0], options);
    } catch (error: any) {
      console.warn('Error during camera capture:', error);
      const errMsg = String(error?.message || error || '');
      if (/permission/i.test(errMsg)) {
        showPermissionSettingsAlert(
          'Camera Permission Required',
          'Please allow Camera and Storage/Photos permissions in Settings to capture your photo.',
        );
      } else if (/activity|intent|camera/i.test(errMsg)) {
        Alert.alert(
          'Camera Unavailable',
          `Unable to launch the device camera (${errMsg || 'No camera handler found'}). Please check that your phone Camera app is enabled and not restricted.`,
        );
      } else {
        Alert.alert(
          'Camera Error',
          errMsg || 'Unable to open camera. Please try again or restart the app.',
        );
      }
      return null;
    }
  },

  async processPickedAsset(
    asset: ImagePicker.ImagePickerAsset,
    options?: {
      aspect?: [number, number];
    },
  ): Promise<PhotoResult | null> {
    let base64Clean: string | null = null;
    let finalUri = asset.uri;
    let width = asset.width || 360;
    let height = asset.height || 360;

    try {
      const isSquare = (options?.aspect?.[0] || 1) === (options?.aspect?.[1] || 1);
      const targetWidth = isSquare ? 360 : 540;

      // Resize by width only so ImageManipulator preserves the camera's natural orientation
      const manipResult = await ImageManipulator.manipulateAsync(
        asset.uri,
        [{ resize: { width: targetWidth } }],
        { compress: 0.45, format: ImageManipulator.SaveFormat.JPEG, base64: true },
      );
      if (manipResult.base64 && manipResult.base64.length > 50) {
        base64Clean = manipResult.base64;
      }
      if (manipResult.uri) {
        finalUri = manipResult.uri;
      }
      if (manipResult.width) width = manipResult.width;
      if (manipResult.height) height = manipResult.height;
    } catch (manipErr) {
      console.warn('ImageManipulator compression fallback:', manipErr);
    }

    if (!base64Clean && asset.base64 && asset.base64.length > 50) {
      base64Clean = asset.base64;
    }

    if (!base64Clean && finalUri) {
      try {
        const fsBase64 = await FileSystem.readAsStringAsync(finalUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (fsBase64 && fsBase64.length > 50) {
          base64Clean = fsBase64;
        }
      } catch (fsErr) {
        console.warn('FileSystem readAsStringAsync notice:', fsErr);
        if (asset.uri && asset.uri !== finalUri) {
          try {
            const fsBase64Alt = await FileSystem.readAsStringAsync(asset.uri, {
              encoding: FileSystem.EncodingType.Base64,
            });
            if (fsBase64Alt && fsBase64Alt.length > 50) {
              base64Clean = fsBase64Alt;
            }
          } catch {}
        }
      }
    }

    if (base64Clean) {
      const raw = base64Clean.includes(',') ? base64Clean.split(',')[1] : base64Clean;
      const fullDataUrl = `data:image/jpeg;base64,${raw}`;
      return {
        uri: fullDataUrl,
        width,
        height,
        base64: fullDataUrl,
      };
    }

    Alert.alert(
      'Photo Encoding Failed',
      'The captured photo could not be processed for upload. Please capture the photo again.',
    );
    return null;
  },

  async recoverPendingCameraResult(options?: {
    aspect?: [number, number];
  }): Promise<PhotoResult | null> {
    if (Platform.OS !== 'android') return null;
    try {
      const pendingFn = (ImagePicker as any).getPendingResultAsync;
      if (typeof pendingFn !== 'function') return null;
      const pending = await pendingFn.call(ImagePicker);
      const firstResult = Array.isArray(pending) ? pending[0] : pending;
      if (!firstResult || firstResult.canceled || !Array.isArray(firstResult.assets) || firstResult.assets.length === 0) {
        return null;
      }
      return await this.processPickedAsset(firstResult.assets[0], options);
    } catch (err) {
      console.warn('Pending camera recovery check failed:', err);
      return null;
    }
  },

  
  async selectFromGallery(): Promise<PhotoResult | null> {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.7,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return null;
      }

      const asset = result.assets[0];
      return {
        uri: asset.uri,
        width: asset.width,
        height: asset.height,
      };
    } catch (error) {
      console.warn('Error selecting photo from gallery:', error);
      return null;
    }
  },
};
