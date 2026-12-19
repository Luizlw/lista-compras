export async function connectFirebase(config, listId) {
  const base = 'https://www.gstatic.com/firebasejs/11.10.0/';
  const [app, auth, store] = await Promise.all([
    import(base+'firebase-app.js'), import(base+'firebase-auth.js'), import(base+'firebase-firestore.js'),
  ]);
  const firebase = app.initializeApp(config);
  const authentication = auth.getAuth(firebase);
  const db = store.getFirestore(firebase);
  const collection = store.collection(db,'lists',listId,'items');
  return {
    observeUser: callback => auth.onAuthStateChanged(authentication, callback),
    signIn: () => auth.signInWithPopup(authentication,new auth.GoogleAuthProvider()),
    signOut: () => auth.signOut(authentication),
    listen: (callback,onError,weekId=listId) => store.onSnapshot(weekId===listId?collection:store.collection(db,"lists",weekId,"items"),{includeMetadataChanges:true},snapshot => {
      if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
        callback(new Map(snapshot.docs.map(doc=>[doc.id,doc.data().value])));
      }
    },onError),
    write: (id,value) => store.setDoc(store.doc(collection,id),{value}),
  };
}

