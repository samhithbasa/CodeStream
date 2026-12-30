// node -r ./tests/pretend-db.cjs Api.js : a database in memory, so tests need nothing installed.
// It knows only what the server's own routes use. With TEST_MONGODB_URI the real thing is used.
const Module = require('module');
const { ObjectId } = require('mongodb');

const all = {};
const same = (a, b) => String(a) === String(b);
const fits = (doc, query) => Object.entries(query).every(([key, value]) => same(doc[key], value));
const collection = (name) => {
    const docs = (all[name] ??= []);
    return {
        async createIndex() {},
        async findOne(query) { return docs.find((d) => fits(d, query)) ?? null; },
        find(query = {}) {
            let found = docs.filter((d) => fits(d, query));
            const cursor = {
                sort(order) {
                    const [[key, way]] = Object.entries(order);
                    found = [...found].sort((a, b) => (a[key] > b[key] ? 1 : -1) * way);
                    return cursor;
                },
                async toArray() { return found; }
            };
            return cursor;
        },
        async insertOne(doc) {
            doc._id ??= new ObjectId();
            docs.push(doc);
            return { insertedId: doc._id };
        },
        async updateOne(query, change, options) {
            let doc = docs.find((d) => fits(d, query));
            if (!doc) {
                if (!options?.upsert) return { modifiedCount: 0 };
                docs.push((doc = { _id: new ObjectId(), ...query }));
            }
            Object.assign(doc, change.$set);
            return { modifiedCount: 1 };
        },
        async replaceOne(query, doc) {
            const at = docs.findIndex((d) => fits(d, query));
            if (at < 0) docs.push({ ...query, ...doc });
            else docs[at] = { ...query, ...doc };
        },
        async deleteOne(query) {
            const at = docs.findIndex((d) => fits(d, query));
            if (at >= 0) docs.splice(at, 1);
            return { deletedCount: at >= 0 ? 1 : 0 };
        },
        async deleteMany(query) {
            const gone = docs.filter((d) => fits(d, query));
            gone.forEach((d) => docs.splice(docs.indexOf(d), 1));
            return { deletedCount: gone.length };
        }
    };
};

const load = Module._load;
Module._load = function (request, ...rest) {
    return /^\.\.?\/db$/.test(request) ? { connect: async () => {}, getDb: () => ({ collection }) } : load.call(this, request, ...rest);
};
